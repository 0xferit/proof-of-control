import { describe, expect, it } from "vitest";
import { decodeBase58, encodeBase58 } from "../../src/protocol";

const SEED = 0x2545f491;
const LCG_MULTIPLIER = 1103515245;
const LCG_INCREMENT = 12345;
const LCG_OUTPUT_SHIFT = 16;
const ROUNDS = 200;
const MAX_LENGTH = 80;
const BYTE_VALUES = 256;
const MAX_LEADING_ZEROS = 4;

const textBytes = (text: string) => new TextEncoder().encode(text);

describe("base58", () => {
  it("matches the well known vectors", () => {
    expect(encodeBase58(textBytes("Hello World!"))).toBe("2NEpo7TZRRrLZSi2U");
    expect(encodeBase58(Uint8Array.of(0, 0, 1))).toBe("112");
    expect(encodeBase58(new Uint8Array())).toBe("");
  });

  it("round trips seeded random inputs including leading zero bytes", () => {
    let state = SEED;
    const next = () => {
      state = (Math.imul(state, LCG_MULTIPLIER) + LCG_INCREMENT) >>> 0;
      return state >>> LCG_OUTPUT_SHIFT;
    };
    for (let round = 0; round < ROUNDS; round += 1) {
      const bytes = Uint8Array.from({ length: next() % MAX_LENGTH }, () => next() % BYTE_VALUES);
      bytes.fill(0, 0, Math.min(next() % MAX_LEADING_ZEROS, bytes.length));
      expect(decodeBase58(encodeBase58(bytes))).toEqual(bytes);
    }
  });

  it("refuses characters outside the alphabet", () => {
    for (const bad of ["0", "O", "I", "l", "+", "_", "-", " ", "é"]) {
      expect(decodeBase58(`abc${bad}def`)).toBeNull();
    }
  });
});
