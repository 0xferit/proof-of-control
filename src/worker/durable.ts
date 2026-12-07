import { DurableObject } from "cloudflare:workers";
import { nowSeconds } from "../protocol/clock";
import {
  MAILBOX_MAX_ANSWERS,
  MILLISECONDS_PER_SECOND,
  READS_PER_MINUTE,
  WRITES_PER_MINUTE,
} from "../protocol/policy";
import type { GetAnswersResponse, PostAnswerResponse } from "../relay/contract";
import {
  freshRateState,
  type RateState,
  retentionCutoff,
  retentionDeadline,
  takeToken,
} from "./rules";

type StoredAnswer = GetAnswersResponse["answers"][number];

export type PostOutcome =
  | ({ outcome: "stored" } & PostAnswerResponse)
  | { outcome: "full" }
  | { outcome: "limited" };

export type ReadOutcome = { outcome: "answers"; answers: StoredAnswer[] } | { outcome: "limited" };

/**
 * The sealed answers of one request. Each answer is deleted `RELAY_RETENTION_SECONDS` after it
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
      ctx.storage.sql.exec(`
        CREATE TABLE IF NOT EXISTS answers (
          sealed TEXT PRIMARY KEY,
          receivedAt INTEGER NOT NULL
        )
      `);
    });
  }

  /** Stores `sealed` once: unless rate limited, a repeat of a retained answer returns its first arrival time. */
  async post(sealed: string, rateKey: string): Promise<PostOutcome> {
    const now = nowSeconds();
    if (!this.allow(this.writeRates, rateKey, WRITES_PER_MINUTE, now)) {
      return { outcome: "limited" };
    }
    this.purgeExpired(now);
    const sql = this.ctx.storage.sql;
    const existing = sql
      .exec<PostAnswerResponse>("SELECT receivedAt FROM answers WHERE sealed = ?", sealed)
      .toArray()[0];
    if (existing !== undefined) {
      return { outcome: "stored", receivedAt: existing.receivedAt };
    }
    const { count } = sql.exec<{ count: number }>("SELECT COUNT(*) AS count FROM answers").one();
    if (count >= MAILBOX_MAX_ANSWERS) {
      return { outcome: "full" };
    }
    sql.exec("INSERT INTO answers (sealed, receivedAt) VALUES (?, ?)", sealed, now);
    await this.scheduleDeletion();
    return { outcome: "stored", receivedAt: now };
  }

  /** Every unexpired answer, oldest first. */
  read(rateKey: string): ReadOutcome {
    const now = nowSeconds();
    if (!this.allow(this.readRates, rateKey, READS_PER_MINUTE, now)) {
      return { outcome: "limited" };
    }
    this.purgeExpired(now);
    const answers = this.ctx.storage.sql
      .exec<StoredAnswer>("SELECT sealed, receivedAt FROM answers ORDER BY receivedAt, rowid")
      .toArray();
    return { outcome: "answers", answers };
  }

  override async alarm(): Promise<void> {
    this.purgeExpired(nowSeconds());
    await this.scheduleDeletion();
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
    this.ctx.storage.sql.exec("DELETE FROM answers WHERE receivedAt <= ?", retentionCutoff(now));
  }

  private async scheduleDeletion(): Promise<void> {
    const { oldest } = this.ctx.storage.sql
      .exec<{ oldest: number | null }>("SELECT MIN(receivedAt) AS oldest FROM answers")
      .one();
    if (oldest === null) {
      await this.ctx.storage.deleteAlarm();
    } else {
      await this.ctx.storage.setAlarm(retentionDeadline(oldest) * MILLISECONDS_PER_SECOND);
    }
  }
}
