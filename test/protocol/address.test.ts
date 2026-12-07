import { describe, expect, it } from "vitest";
import { type Address, compareAddresses, parseAddress } from "../../src/protocol";
import { EVM_VECTORS } from "./vectors";

const CHECKSUMMED = must0();

function must0(): Address {
  const vector = EVM_VECTORS[0];
  if (!vector) throw new Error("no vector");
  return vector.address;
}

describe("parseAddress", () => {
  it("accepts a checksummed address, trims it, and checksums an all-lowercase one", () => {
    expect(parseAddress(`  ${CHECKSUMMED}\n`)).toEqual({ ok: true, value: CHECKSUMMED });
    expect(parseAddress(CHECKSUMMED.toLowerCase())).toEqual({ ok: true, value: CHECKSUMMED });
  });

  it.each([
    ["empty", "", "empty"],
    ["uppercase prefix", `0X${CHECKSUMMED.slice(2)}`, "not-hex"],
    ["missing prefix", CHECKSUMMED.slice(2), "not-hex"],
    ["short", CHECKSUMMED.slice(0, 40), "bad-length"],
    ["non hex", `0x${"g".repeat(40)}`, "not-hex"],
    ["name", "vitalik.eth", "name-not-supported"],
  ])("refuses %s", (_label, raw, problem) => {
    expect(parseAddress(raw)).toEqual({ ok: false, problem });
  });

  it("refuses one flipped letter case as a bad checksum, never as a different wallet", () => {
    const flipped = CHECKSUMMED.replace(/[a-f]/, (letter) => letter.toUpperCase());
    const alreadyUpper = flipped === CHECKSUMMED;
    const wrongCase = alreadyUpper
      ? CHECKSUMMED.replace(/[A-F]/, (letter) => letter.toLowerCase())
      : flipped;
    expect(parseAddress(wrongCase)).toEqual({ ok: false, problem: "bad-checksum" });
  });
});

describe("compareAddresses", () => {
  const other = (tail: string): Address => `0x${CHECKSUMMED.slice(2, 5)}${tail}`;

  it("treats case differences as the same wallet", () => {
    expect(compareAddresses(CHECKSUMMED, CHECKSUMMED.toLowerCase() as Address).same).toBe(true);
  });

  it("flags a look-alike at 3 shared leading characters but not at 2", () => {
    const three = other("1".repeat(37));
    const two =
      `0x${CHECKSUMMED.slice(2, 4)}${CHECKSUMMED.charAt(4) === "1" ? "2" : "1"}${"1".repeat(37)}` as Address;
    expect(compareAddresses(CHECKSUMMED, three)).toMatchObject({ same: false, lookAlike: true });
    expect(compareAddresses(CHECKSUMMED, two).lookAlike).toBe(false);
  });

  it("flags a look-alike at 3 shared trailing characters and lists differing positions", () => {
    const tail = CHECKSUMMED.slice(-3);
    const trailing = `0x${"1".repeat(37)}${tail}` as Address;
    const comparison = compareAddresses(CHECKSUMMED, trailing);
    expect(comparison.lookAlike).toBe(true);
    expect(comparison.differingIndexes).toHaveLength(35);
    expect(comparison.differingIndexes).toContain(2);
    expect(comparison.differingIndexes).not.toContain(39);
    expect(comparison.differingIndexes).not.toContain(41);
  });

  it("lists exactly the positions where two addresses differ, and ignores letter case", () => {
    const replace = (address: string, index: number): string => {
      const swap = address.charAt(index) === "f" ? "e" : "f";
      return `${address.slice(0, index)}${swap}${address.slice(index + 1)}`;
    };
    const changed = replace(replace(CHECKSUMMED, 10), 20) as Address;
    expect(compareAddresses(CHECKSUMMED, changed).differingIndexes).toEqual([10, 20]);
    const lowercase = CHECKSUMMED.toLowerCase() as Address;
    expect(compareAddresses(CHECKSUMMED, lowercase)).toEqual({
      same: true,
      lookAlike: false,
      differingIndexes: [],
    });
  });
});
