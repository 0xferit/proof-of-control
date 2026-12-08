import { DurableObject } from "cloudflare:workers";
import { nowSeconds } from "../protocol/clock";
import { toHex } from "../protocol/hex";
import { MILLISECONDS_PER_SECOND, READS_PER_MINUTE, WRITES_PER_MINUTE } from "../protocol/policy";
import type { ListedReply } from "../relay/contract";
import {
  listReplies,
  migrateRepliesTable,
  nextDeletionAt,
  purgeExpired,
  readReply,
  type StoreOutcome,
  storeReply,
} from "./replies";
import { freshRateState, type RateState, takeToken } from "./rules";

export type PostOutcome = StoreOutcome | { outcome: "limited" };

export type ListOutcome = { outcome: "replies"; replies: ListedReply[] } | { outcome: "limited" };

export type ReplyOutcome =
  | { outcome: "reply"; sealed: Uint8Array }
  | { outcome: "missing" }
  | { outcome: "limited" };

const SHA_256 = "SHA-256";

async function digestOf(sealed: Uint8Array): Promise<string> {
  return toHex(new Uint8Array(await crypto.subtle.digest(SHA_256, sealed.slice())));
}

/**
 * The sealed replies of one request, keyed by the hex SHA-256 of their bytes. Each reply is deleted `RELAY_RETENTION_SECONDS` after it
 * arrives: expired replies are purged before every read and write, and an alarm at the oldest
 * deadline purges what expired and sets the next, so a mailbox nobody touches empties itself.
 * Rate counters live in memory only.
 */
export class Mailbox extends DurableObject {
  private readonly writeRates = new Map<string, RateState>();
  private readonly readRates = new Map<string, RateState>();

  constructor(ctx: DurableObjectState, env: Cloudflare.Env) {
    super(ctx, env);
    ctx.blockConcurrencyWhile(async () => migrateRepliesTable(ctx.storage.sql));
  }

  /**
   * Stores `sealed` once: unless rate limited, a repeat of a retained reply returns its first
   * arrival time. `full` means the mailbox holds `MAILBOX_MAX_REPLIES` or storage has no room.
   */
  async post(sealed: Uint8Array, rateKey: string): Promise<PostOutcome> {
    const now = nowSeconds();
    if (!this.allow(this.writeRates, rateKey, WRITES_PER_MINUTE, now)) {
      return { outcome: "limited" };
    }
    const sql = this.ctx.storage.sql;
    purgeExpired(sql, now);
    const stored = storeReply(sql, await digestOf(sealed), sealed, now);
    if (stored.outcome === "stored") {
      await this.scheduleDeletion();
    }
    return stored;
  }

  /** The digest, size and arrival time of every unexpired reply, oldest first. */
  list(rateKey: string): ListOutcome {
    return this.startRead(rateKey)
      ? { outcome: "replies", replies: listReplies(this.ctx.storage.sql) }
      : { outcome: "limited" };
  }

  /** The sealed bytes of the unexpired reply with this digest. */
  reply(digest: string, rateKey: string): ReplyOutcome {
    if (!this.startRead(rateKey)) {
      return { outcome: "limited" };
    }
    const sealed = readReply(this.ctx.storage.sql, digest);
    return sealed === null ? { outcome: "missing" } : { outcome: "reply", sealed };
  }

  override async alarm(): Promise<void> {
    purgeExpired(this.ctx.storage.sql, nowSeconds());
    await this.scheduleDeletion();
  }

  private startRead(rateKey: string): boolean {
    const now = nowSeconds();
    if (!this.allow(this.readRates, rateKey, READS_PER_MINUTE, now)) {
      return false;
    }
    purgeExpired(this.ctx.storage.sql, now);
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

  private async scheduleDeletion(): Promise<void> {
    const dueAt = nextDeletionAt(this.ctx.storage.sql);
    if (dueAt === null) {
      await this.ctx.storage.deleteAlarm();
    } else {
      await this.ctx.storage.setAlarm(dueAt * MILLISECONDS_PER_SECOND);
    }
  }
}
