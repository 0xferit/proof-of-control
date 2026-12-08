import { DurableObject } from "cloudflare:workers";
import { nowSeconds } from "../protocol/clock";
import { toHex } from "../protocol/hex";
import {
  MAILBOX_MAX_ANSWERS,
  MILLISECONDS_PER_SECOND,
  READS_PER_MINUTE,
  WRITES_PER_MINUTE,
} from "../protocol/policy";
import type { ListedAnswer, PostAnswerResponse } from "../relay/contract";
import {
  freshRateState,
  isStorageFull,
  type RateState,
  retentionCutoff,
  retentionDeadline,
  takeToken,
} from "./rules";

export type PostOutcome =
  | ({ outcome: "stored" } & PostAnswerResponse)
  | { outcome: "full" }
  | { outcome: "limited" };

export type ListOutcome = { outcome: "answers"; answers: ListedAnswer[] } | { outcome: "limited" };

export type AnswerOutcome =
  | { outcome: "answer"; sealed: Uint8Array }
  | { outcome: "missing" }
  | { outcome: "limited" };

const SHA_256 = "SHA-256";
const ANSWERS_TABLE = "sealed_answers";

async function digestOf(sealed: Uint8Array): Promise<string> {
  return toHex(new Uint8Array(await crypto.subtle.digest(SHA_256, sealed.slice())));
}

/**
 * The sealed answers of one request, keyed by the hex SHA-256 of their bytes. Each answer is deleted `RELAY_RETENTION_SECONDS` after it
 * arrives: expired answers are purged before every read and write, and an alarm at the oldest
 * deadline purges what expired and sets the next, so a mailbox nobody touches empties itself.
 * Rate counters live in memory only.
 */
export class Mailbox extends DurableObject {
  private readonly writeRates = new Map<string, RateState>();
  private readonly readRates = new Map<string, RateState>();

  constructor(ctx: DurableObjectState, env: Cloudflare.Env) {
    super(ctx, env);
    ctx.blockConcurrencyWhile(async () => {
      ctx.storage.sql.exec("DROP TABLE IF EXISTS answers");
      ctx.storage.sql.exec(`
        CREATE TABLE IF NOT EXISTS ${ANSWERS_TABLE} (
          digest TEXT PRIMARY KEY,
          sealed BLOB NOT NULL,
          receivedAt INTEGER NOT NULL
        )
      `);
    });
  }

  /**
   * Stores `sealed` once: unless rate limited, a repeat of a retained answer returns its first
   * arrival time. `full` means the mailbox holds `MAILBOX_MAX_ANSWERS` or storage has no room.
   */
  async post(sealed: Uint8Array, rateKey: string): Promise<PostOutcome> {
    const now = nowSeconds();
    if (!this.allow(this.writeRates, rateKey, WRITES_PER_MINUTE, now)) {
      return { outcome: "limited" };
    }
    this.purgeExpired(now);
    const sql = this.ctx.storage.sql;
    const digest = await digestOf(sealed);
    const existing = sql
      .exec<PostAnswerResponse>(`SELECT receivedAt FROM ${ANSWERS_TABLE} WHERE digest = ?`, digest)
      .toArray()[0];
    if (existing !== undefined) {
      return { outcome: "stored", receivedAt: existing.receivedAt };
    }
    const { count } = sql
      .exec<{ count: number }>(`SELECT COUNT(*) AS count FROM ${ANSWERS_TABLE}`)
      .one();
    if (count >= MAILBOX_MAX_ANSWERS) {
      return { outcome: "full" };
    }
    try {
      sql.exec(
        `INSERT INTO ${ANSWERS_TABLE} (digest, sealed, receivedAt) VALUES (?, ?, ?)`,
        digest,
        sealed.slice().buffer,
        now,
      );
    } catch (error) {
      if (isStorageFull(error)) {
        return { outcome: "full" };
      }
      throw error;
    }
    await this.scheduleDeletion();
    return { outcome: "stored", receivedAt: now };
  }

  /** The digest, size and arrival time of every unexpired answer, oldest first. */
  list(rateKey: string): ListOutcome {
    if (!this.startRead(rateKey)) {
      return { outcome: "limited" };
    }
    const answers = this.ctx.storage.sql
      .exec<ListedAnswer>(
        `SELECT digest, length(sealed) AS size, receivedAt FROM ${ANSWERS_TABLE} ORDER BY receivedAt, rowid`,
      )
      .toArray();
    return { outcome: "answers", answers };
  }

  /** The sealed bytes of the unexpired answer with this digest. */
  answer(digest: string, rateKey: string): AnswerOutcome {
    if (!this.startRead(rateKey)) {
      return { outcome: "limited" };
    }
    const row = this.ctx.storage.sql
      .exec<{ sealed: ArrayBuffer }>(`SELECT sealed FROM ${ANSWERS_TABLE} WHERE digest = ?`, digest)
      .toArray()[0];
    return row === undefined
      ? { outcome: "missing" }
      : { outcome: "answer", sealed: new Uint8Array(row.sealed) };
  }

  override async alarm(): Promise<void> {
    this.purgeExpired(nowSeconds());
    await this.scheduleDeletion();
  }

  private startRead(rateKey: string): boolean {
    const now = nowSeconds();
    if (!this.allow(this.readRates, rateKey, READS_PER_MINUTE, now)) {
      return false;
    }
    this.purgeExpired(now);
    return true;
  }

  private allow(
    rates: Map<string, RateState>,
    rateKey: string,
    limit: number,
    now: number,
  ): boolean {
    const taken = takeToken(rates.get(rateKey) ?? freshRateState(now), limit, now);
    rates.set(rateKey, taken.state);
    return taken.allowed;
  }

  private purgeExpired(now: number): void {
    this.ctx.storage.sql.exec(
      `DELETE FROM ${ANSWERS_TABLE} WHERE receivedAt <= ?`,
      retentionCutoff(now),
    );
  }

  private async scheduleDeletion(): Promise<void> {
    const { oldest } = this.ctx.storage.sql
      .exec<{ oldest: number | null }>(`SELECT MIN(receivedAt) AS oldest FROM ${ANSWERS_TABLE}`)
      .one();
    if (oldest === null) {
      await this.ctx.storage.deleteAlarm();
    } else {
      await this.ctx.storage.setAlarm(retentionDeadline(oldest) * MILLISECONDS_PER_SECOND);
    }
  }
}
