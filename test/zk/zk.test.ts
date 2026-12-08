import { readFileSync } from "node:fs";
import { hexToBytes } from "@noble/hashes/utils.js";
import { beforeAll, describe, expect, it } from "vitest";
import { loadZk, type ProveInput, ZK_MODULE_URL, type Zk } from "../../src/zk";
import { readZkVectors } from "../support/zk-vectors";

/** Proving is CPU-bound: about 1 to 2 s on an idle machine, several times that under load. */
const PROVING_TIMEOUT_MS = 30_000;
const CURVE_ORDER = hexToBytes("fffffffffffffffffffffffffffffffebaaedce6af48a03bbfd25e8cd0364141");

function flipLastBit(bytes: Uint8Array): Uint8Array {
  const copy = bytes.slice();
  copy[copy.length - 1] = (copy.at(-1) ?? 0) ^ 1;
  return copy;
}

describe("the zero-knowledge module", () => {
  let zk: Zk;
  let input: ProveInput;
  let zeroDigestSignature: Uint8Array;
  let proof: Uint8Array;

  beforeAll(async () => {
    zk = await loadZk(readFileSync(ZK_MODULE_URL));
    ({ input, zeroDigestSignature } = readZkVectors());
    const made = zk.prove(input);
    if (made === null) {
      throw new Error("the module could not prove the test vector");
    }
    proof = made;
  }, PROVING_TIMEOUT_MS);

  it("verifies its own proof", () => {
    expect(zk.verify({ digest: input.digest, address: input.address, proof })).toBe(true);
  });

  it("rejects another address", () => {
    expect(zk.verify({ digest: input.digest, address: flipLastBit(input.address), proof })).toBe(
      false,
    );
  });

  it("rejects another digest", () => {
    expect(zk.verify({ digest: flipLastBit(input.digest), address: input.address, proof })).toBe(
      false,
    );
  });

  it("refuses to prove a digest equal to the curve order", () => {
    expect(zk.prove({ ...input, digest: CURVE_ORDER, signature: zeroDigestSignature })).toBeNull();
  });

  it("refuses inputs of the wrong length", () => {
    expect(zk.prove({ ...input, publicKey: input.publicKey.subarray(1) })).toBeNull();
    expect(zk.verify({ digest: input.digest.subarray(1), address: input.address, proof })).toBe(
      false,
    );
  });

  it("rejects a modified proof", () => {
    const modified = proof.slice();
    const middle = Math.floor(modified.length / 2);
    modified[middle] = (modified[middle] ?? 0) ^ 1;
    expect(zk.verify({ digest: input.digest, address: input.address, proof: modified })).toBe(
      false,
    );
  });

  it(
    "proves twice in one module without failing",
    () => {
      const second = zk.prove(input);
      expect(second).not.toBeNull();
      expect(
        zk.verify({ digest: input.digest, address: input.address, proof: second ?? proof }),
      ).toBe(true);
    },
    PROVING_TIMEOUT_MS,
  );
});
