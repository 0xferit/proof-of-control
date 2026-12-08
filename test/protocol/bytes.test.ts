import { describe, expect, it } from "vitest";
import { containsBytes, proofFreeOf, SCALAR_BYTES } from "../../src/protocol";

describe("containsBytes", () => {
  const haystack = new Uint8Array([1, 2, 3, 1, 2, 4, 9]);

  it("finds a run at the start, in the middle after a partial match, and at the very end", () => {
    expect(containsBytes(haystack, new Uint8Array([1, 2, 3]))).toBe(true);
    expect(containsBytes(haystack, new Uint8Array([1, 2, 4]))).toBe(true);
    expect(containsBytes(haystack, new Uint8Array([4, 9]))).toBe(true);
  });

  it("does not find a run that is absent, cut off by the end, or longer than the bytes", () => {
    expect(containsBytes(haystack, new Uint8Array([2, 1]))).toBe(false);
    expect(containsBytes(haystack, new Uint8Array([9, 1]))).toBe(false);
    expect(containsBytes(new Uint8Array([1, 2]), new Uint8Array([1, 2, 3]))).toBe(false);
  });
});

describe("proofFreeOf", () => {
  const scalar = (fill: number) => new Uint8Array(SCALAR_BYTES).fill(fill);
  const r = scalar(1);
  const s = scalar(2);
  const signature = new Uint8Array([...r, ...s]);
  const x = scalar(3);
  const publicKey = new Uint8Array([4, ...x, ...scalar(4)]);
  const padding = new Uint8Array([9, 9, 9]);

  it("withholds a proof holding one half of a signature or one coordinate of a prefixed key", () => {
    expect(proofFreeOf(new Uint8Array([...padding, ...s]), [signature, publicKey])).toBeNull();
    expect(proofFreeOf(new Uint8Array([...x, ...padding]), [publicKey])).toBeNull();
  });

  it("withholds a proof holding a secret shorter than a scalar, which is searched for whole", () => {
    const short = new Uint8Array([7, 8, 7]);
    expect(proofFreeOf(new Uint8Array([...padding, ...short]), [short])).toBeNull();
    const without = new Uint8Array([...padding, 7, 8]);
    expect(proofFreeOf(without, [short])).toBe(without);
  });

  it("withholds every proof when a secret is empty", () => {
    expect(proofFreeOf(padding, [new Uint8Array()])).toBeNull();
  });

  it("returns a proof that holds only part of a scalar unchanged", () => {
    const partial = new Uint8Array([...padding, ...r.slice(1), ...padding]);
    expect(proofFreeOf(partial, [signature, publicKey])).toBe(partial);
  });
});
