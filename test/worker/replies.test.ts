import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { RELAY_RETENTION_SECONDS } from "../../src/protocol/policy";
import {
  listReplies,
  migrateRepliesTable,
  nextDeletionAt,
  purgeExpired,
  readReply,
  type Sql,
  type SqlRow,
  storeReply,
} from "../../src/worker/replies";

const ARRIVED = 1_700_000_000;
const LATER_BY = 10;

function memorySql(): Sql {
  const database = new DatabaseSync(":memory:");
  const toInput = (value: unknown): SQLInputValue =>
    value instanceof ArrayBuffer ? new Uint8Array(value) : (value as SQLInputValue);
  const toOutput = (value: unknown) =>
    value instanceof Uint8Array ? value.slice().buffer : (value as SqlRow[string]);
  return {
    exec<T extends SqlRow>(query: string, ...bindings: unknown[]) {
      const rows = database
        .prepare(query)
        .all(...bindings.map(toInput))
        .map(
          (row) => Object.fromEntries(Object.entries(row).map(([k, v]) => [k, toOutput(v)])) as T,
        );
      return {
        toArray: () => rows,
        one: () => {
          const [only] = rows;
          if (only === undefined || rows.length !== 1) {
            throw new Error(`expected one row, got ${rows.length}`);
          }
          return only;
        },
      };
    },
  };
}

function mailbox(): Sql {
  const sql = memorySql();
  migrateRepliesTable(sql);
  return sql;
}

describe("the retention of replies", () => {
  it("keeps a reply until the retention period has passed and deletes it at the deadline", () => {
    const sql = mailbox();
    const sealed = new Uint8Array([1, 2, 3]);
    expect(storeReply(sql, "aa", sealed, ARRIVED)).toEqual({
      outcome: "stored",
      receivedAt: ARRIVED,
    });

    purgeExpired(sql, ARRIVED + RELAY_RETENTION_SECONDS - 1);
    expect(listReplies(sql)).toEqual([{ digest: "aa", size: sealed.length, receivedAt: ARRIVED }]);
    expect(readReply(sql, "aa")).toEqual(sealed);

    purgeExpired(sql, ARRIVED + RELAY_RETENTION_SECONDS);
    expect(listReplies(sql)).toEqual([]);
    expect(readReply(sql, "aa")).toBeNull();
  });

  it("names the oldest reply's deadline as the next deletion, and none for an empty mailbox", () => {
    const sql = mailbox();
    expect(nextDeletionAt(sql)).toBeNull();
    storeReply(sql, "aa", new Uint8Array([1]), ARRIVED);
    storeReply(sql, "bb", new Uint8Array([2]), ARRIVED + LATER_BY);
    expect(nextDeletionAt(sql)).toBe(ARRIVED + RELAY_RETENTION_SECONDS);

    purgeExpired(sql, ARRIVED + RELAY_RETENTION_SECONDS);
    expect(nextDeletionAt(sql)).toBe(ARRIVED + LATER_BY + RELAY_RETENTION_SECONDS);

    purgeExpired(sql, ARRIVED + LATER_BY + RELAY_RETENTION_SECONDS);
    expect(nextDeletionAt(sql)).toBeNull();
  });
});
