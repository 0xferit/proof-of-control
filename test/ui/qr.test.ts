import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { encodeQr } from "../../src/ui/qr";

type Reference = {
  id: string;
  text: string;
  mask: number;
  version: number;
} & ({ bits: string; sha256?: undefined } | { bits?: undefined; sha256: string });

const REFERENCES: Reference[] = [
  {
    id: "v1-mask0",
    text: "hello",
    mask: 0,
    version: 1,
    bits: "111111100110001111111100000101100001000001101110100101101011101101110100011001011101101110101100101011101100000100000101000001111111101010101111111000000000011100000000101010100101000010010001011000010001000011010100101110100011111110010000000001000010011010110010101010000000000001111010100111111111100011011100111100000100011110110000101110101011011100011101110100100001100110101110101110100010101100000100100001010010111111101110101100011",
  },
  {
    id: "v3-mask5",
    text: "https://proof.example/sign#abc",
    mask: 5,
    version: 3,
    bits: "1111111001011001110000111111110000010111001101110101000001101110101111110100011010111011011101010110000110110101110110111010001000011111001011101100000100010100100101010000011111111010101010101010111111100000000111110111000100000000100000101010000011000110011100111110101000100101100011011000011010001111111100000100000000001001111110000001011010000001001101010101100011110000111110100110010001111101110011110010101100100001000011011001010010011100001001010010010101000110110000001110100001100101010000010111000111011101111100101001000001001100110100110000100111011000000110010000100111100001101101011111101110000000011101010001010001100011111110000110000011101011100100000100001101110011000100011011101001101110100111111100010111010011011100011010101110101110100010110111100011111101000001001010011101000001110111111110101000010101010011100",
  },
  {
    id: "v6-mask2",
    text: "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAzzzzzzzzzzzzzzzzzzzz",
    mask: 2,
    version: 6,
    sha256: "fd44b4ea35bebbcdb03994ef01967cb6f6c8b102aa5b17d5e37bc101abcf004e",
  },
  {
    id: "v10-mask7",
    text: "https://proof.example/sign#k3Zqk3Zqk3Zqk3Zqk3Zqk3Zqk3Zqk3Zqk3Zqk3Zqk3Zqk3Zqk3Zqk3Zqk3Zqk3Zqk3Zqk3Zqk3Zqk3Zqk3Zqk3Zqk3Zqk3Zqk3Zqk3Zqk3Zqk3Zqk3Zqk3Zqk3Zqk3Zqk3Zqk3Zqk3Zqk3Zqk3Zqk3Zqk3Zqk3Zqk3Zqk3Zqk3Zqk3Zqk3Zq",
    mask: 7,
    version: 10,
    sha256: "3b3f1c1f43b4c010bcbc0693148712a4b2756803a6501778189d3fa1d258cb8d",
  },
  {
    id: "v13-mask3",
    text: "The quick brown fox jumps over the lazy dog 0123456789 The quick brown fox jumps over the lazy dog 0123456789 The quick brown fox jumps over the lazy dog 0123456789 The quick brown fox jumps over the lazy dog 0123456789 The quick brown fox jumps over the lazy dog 0123456789 The quick brown fox jumps over the lazy dog 0123456789 ",
    mask: 3,
    version: 13,
    sha256: "db3a9b2a6020f10b065338ba98ca5451385b8e0e338df8008e064b9503c0ee82",
  },
  {
    id: "v20-mask6",
    text: "wallet-proof wallet-proof wallet-proof wallet-proof wallet-proof wallet-proof wallet-proof wallet-proof wallet-proof wallet-proof wallet-proof wallet-proof wallet-proof wallet-proof wallet-proof wallet-proof wallet-proof wallet-proof wallet-proof wallet-proof wallet-proof wallet-proof wallet-proof wallet-proof wallet-proof wallet-proof wallet-proof wallet-proof wallet-proof wallet-proof wallet-proof wallet-proof wallet-proof wallet-proof wallet-proof wallet-proof wallet-proof wallet-proof wallet-proof wallet-proof wallet-proof wallet-proof wallet-proof wallet-proof wallet-proof wallet-proof wallet-proof wallet-proof wallet-proof wallet-proof x",
    mask: 6,
    version: 20,
    sha256: "40e6501f3328df28153349948835939606210ec309acddbe0813ec610921b68b",
  },
];

/**
 * Reference results with the mask left to the penalty rules, both of which pick mask 2. Small
 * symbols are left out: the reference scores edge patterns and dark balance more loosely than
 * ISO/IEC 18004, so it can pick another mask for them; every mask makes a valid code.
 */
const AUTO_MASK_REFERENCES = [
  {
    id: "v13",
    text: REFERENCES[4]?.text ?? "",
    mask: 2,
    version: 13,
    sha256: "5ed0d03be3c8b5c320294c21e6da4e2c1a9d30191f30ad3d8f93254a2f3ff94e",
  },
  {
    id: "v20",
    text: REFERENCES[5]?.text ?? "",
    mask: 2,
    version: 20,
    sha256: "204ae32f05ee6a28cfef35f1f54b91db493020be5114faafba468ef829da3119",
  },
];

function flatten(matrix: boolean[][]): string {
  return matrix.map((row) => row.map((dark) => (dark ? "1" : "0")).join("")).join("");
}

function sizeOf(version: number): number {
  return 17 + 4 * version;
}

describe("encodeQr", () => {
  it.each(REFERENCES)("matches the reference encoder for $id", (reference) => {
    const result = encodeQr(reference.text, reference.mask);
    if (!result.ok) throw new Error("unexpected too-long");
    expect(result.value).toHaveLength(sizeOf(reference.version));
    const bits = flatten(result.value);
    if (reference.bits === undefined) {
      expect(createHash("sha256").update(bits).digest("hex")).toBe(reference.sha256);
    } else {
      expect(bits).toBe(reference.bits);
    }
  });

  it("picks the smallest version that holds the text, at the capacity boundary", () => {
    const sizeFor = (length: number) => {
      const result = encodeQr("a".repeat(length));
      return result.ok ? result.value.length : null;
    };
    expect(sizeFor(14)).toBe(sizeOf(1));
    expect(sizeFor(15)).toBe(sizeOf(2));
    expect(sizeFor(666)).toBe(sizeOf(20));
  });

  it("refuses text that does not fit version 20", () => {
    expect(encodeQr("a".repeat(667))).toEqual({ ok: false, problem: "too-long" });
  });

  it.each(AUTO_MASK_REFERENCES)(
    "chooses the same mask as the reference encoder for $id (mask $mask)",
    (reference) => {
      const result = encodeQr(reference.text);
      if (!result.ok) throw new Error("unexpected too-long");
      expect(result.value).toHaveLength(sizeOf(reference.version));
      expect(createHash("sha256").update(flatten(result.value)).digest("hex")).toBe(
        reference.sha256,
      );
    },
  );
});
