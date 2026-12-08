import { describe, expect, it } from "vitest";
import {
  RATE_WINDOW_SECONDS,
  RELAY_RETENTION_SECONDS,
  WRITES_PER_MINUTE,
} from "../../src/protocol/policy";
import {
  isFromSameOrigin,
  isStorageFull,
  rateKey,
  retentionCutoff,
  retentionDeadline,
  takeToken,
} from "../../src/worker/rules";

const START = 1_000_000;

function requestFrom(origin: string | null, url = "https://proof.example/api/v1/mailbox/x") {
  return new Request(url, { method: "POST", headers: origin === null ? {} : { Origin: origin } });
}

describe("isFromSameOrigin", () => {
  it("accepts the page's own origin and refuses others or none", () => {
    expect(isFromSameOrigin(requestFrom("https://proof.example"))).toBe(true);
    expect(isFromSameOrigin(requestFrom("https://proof.example.evil.test"))).toBe(false);
    expect(isFromSameOrigin(requestFrom("http://proof.example"))).toBe(false);
    expect(isFromSameOrigin(requestFrom(null))).toBe(false);
  });
});

describe("rateKey", () => {
  it("keeps IPv4 as is and maps an IPv4-mapped IPv6 address to its IPv4 key", () => {
    expect(rateKey("203.0.113.7")).toBe("203.0.113.7");
    expect(rateKey("::ffff:203.0.113.7")).toBe("203.0.113.7");
  });

  it("gives every address in one IPv6 /64 the same key, and other /64s another", () => {
    const first = rateKey("2001:db8:1:2:aaaa:bbbb:cccc:dddd");
    expect(rateKey("2001:db8:1:2::1")).toBe(first);
    expect(rateKey("2001:0DB8:0001:0002:0:0:0:9")).toBe(first);
    expect(rateKey("2001:db8:1:3::1")).not.toBe(first);
    expect(rateKey("::1")).not.toBe(first);
  });

  it("falls into one shared bucket when the address is unknown or malformed", () => {
    expect(rateKey("")).toBe(rateKey("not an address"));
    expect(rateKey("256.1.1.1")).toBe(rateKey("not an address"));
  });
});

describe("takeToken", () => {
  it("allows the limit within a minute, refuses the next, and allows again after the minute", () => {
    let state = { windowStart: START, used: 0 };
    for (let call = 0; call < WRITES_PER_MINUTE; call += 1) {
      const taken = takeToken(state, WRITES_PER_MINUTE, START + call);
      expect(taken.allowed).toBe(true);
      state = taken.state;
    }
    const refused = takeToken(state, WRITES_PER_MINUTE, START + RATE_WINDOW_SECONDS - 1);
    expect(refused.allowed).toBe(false);
    const later = takeToken(refused.state, WRITES_PER_MINUTE, START + RATE_WINDOW_SECONDS);
    expect(later.allowed).toBe(true);
    expect(later.state.used).toBe(1);
  });
});

describe("retention", () => {
  it("puts the deadline one retention period after arrival and the cutoff one before now", () => {
    expect(retentionDeadline(START)).toBe(START + RELAY_RETENTION_SECONDS);
    expect(retentionCutoff(retentionDeadline(START))).toBe(START);
  });
});

describe("isStorageFull", () => {
  it("recognises SQLite's full-database error and nothing else", () => {
    expect(isStorageFull(new Error("database or disk is full: SQLITE_FULL"))).toBe(true);
    expect(isStorageFull(new Error("UNIQUE constraint failed: SQLITE_CONSTRAINT"))).toBe(false);
    expect(isStorageFull("SQLITE_FULL")).toBe(false);
  });
});
