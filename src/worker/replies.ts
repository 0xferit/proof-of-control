import { MAILBOX_MAX_REPLIES } from "../protocol/policy";
import type { ListedReply, PostReplyResponse } from "../relay/contract";
import { isStorageFull, retentionCutoff, retentionDeadline } from "./rules";

export type SqlRow = Record<string, ArrayBuffer | string | number | null>;

/** The part of a Durable Object's SQL interface that the replies of a mailbox are kept through. */
export type Sql = {
  exec<T extends SqlRow>(query: string, ...bindings: unknown[]): { toArray(): T[]; one(): T };
};

export type StoreOutcome = ({ outcome: "stored" } & PostReplyResponse) | { outcome: "full" };

const REPLIES_TABLE = "sealed_answers";

/** Drops the table of the retired reply format with its rows, and creates the replies table. */
export function migrateRepliesTable(sql: Sql): void {
  sql.exec("DROP TABLE IF EXISTS answers");
  sql.exec(`
    CREATE TABLE IF NOT EXISTS ${REPLIES_TABLE} (
      digest TEXT PRIMARY KEY,
      sealed BLOB NOT NULL,
      receivedAt INTEGER NOT NULL
    )
  `);
}

/** Deletes every reply that arrived `RELAY_RETENTION_SECONDS` or longer before `now`. */
export function purgeExpired(sql: Sql, now: number): void {
  sql.exec(`DELETE FROM ${REPLIES_TABLE} WHERE receivedAt <= ?`, retentionCutoff(now));
}

/**
 * Stores `sealed` under `digest` as received at `now`; a repeat of a reply still kept returns its
 * first arrival time. `full` means the mailbox holds `MAILBOX_MAX_REPLIES` or storage has no room.
 */
export function storeReply(
  sql: Sql,
  digest: string,
  sealed: Uint8Array,
  now: number,
): StoreOutcome {
  const existing = sql
    .exec<PostReplyResponse>(`SELECT receivedAt FROM ${REPLIES_TABLE} WHERE digest = ?`, digest)
    .toArray()[0];
  if (existing !== undefined) {
    return { outcome: "stored", receivedAt: existing.receivedAt };
  }
  const { count } = sql
    .exec<{ count: number }>(`SELECT COUNT(*) AS count FROM ${REPLIES_TABLE}`)
    .one();
  if (count >= MAILBOX_MAX_REPLIES) {
    return { outcome: "full" };
  }
  try {
    sql.exec(
      `INSERT INTO ${REPLIES_TABLE} (digest, sealed, receivedAt) VALUES (?, ?, ?)`,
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
  return { outcome: "stored", receivedAt: now };
}

/** The digest, size and arrival time of every reply kept, oldest first. */
export function listReplies(sql: Sql): ListedReply[] {
  return sql
    .exec<ListedReply>(
      `SELECT digest, length(sealed) AS size, receivedAt FROM ${REPLIES_TABLE} ORDER BY receivedAt, rowid`,
    )
    .toArray();
}

/** The sealed bytes kept under `digest`, or null. */
export function readReply(sql: Sql, digest: string): Uint8Array | null {
  const row = sql
    .exec<{ sealed: ArrayBuffer }>(`SELECT sealed FROM ${REPLIES_TABLE} WHERE digest = ?`, digest)
    .toArray()[0];
  return row === undefined ? null : new Uint8Array(row.sealed);
}

/** Unix seconds at which the oldest reply kept is due for deletion; null for an empty mailbox. */
export function nextDeletionAt(sql: Sql): number | null {
  const { oldest } = sql
    .exec<{ oldest: number | null }>(`SELECT MIN(receivedAt) AS oldest FROM ${REPLIES_TABLE}`)
    .one();
  return oldest === null ? null : retentionDeadline(oldest);
}
