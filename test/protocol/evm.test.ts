import { describe, expect, it } from "vitest";
import {
  fromHex,
  personalSignDigest,
  publicKeyOfSignature,
  recoverAddress,
  toChecksumAddress,
  toHex,
} from "../../src/protocol";
import { KEY_A } from "../support/fixtures";
import { addressOfKey, signPersonalMessage, uncompressedPublicKey } from "../support/sign";
import { EVM_VECTORS } from "./vectors";

const SECP256K1_ORDER = 0xfffffffffffffffffffffffffffffffebaaedce6af48a03bbfd25e8cd0364141n;
const V_INDEX = 64;
const S_START = 32;

function bytesOf(hex: string): Uint8Array {
  const bytes = fromHex(hex);
  if (bytes === null) {
    throw new Error("bad hex in test");
  }
  return bytes;
}

function toBig(bytes: Uint8Array): bigint {
  return BigInt(`0x${[...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("")}`);
}

function fromBig(value: bigint): Uint8Array {
  return bytesOf(value.toString(16).padStart(64, "0"));
}

describe("recoverAddress", () => {
  it.each(EVM_VECTORS)("recovers $address from an independent signature of %j", (vector) => {
    const result = recoverAddress(vector.message, bytesOf(vector.signature));
    expect(result).toEqual({ ok: true, value: vector.address });
  });

  it("accepts v as 0 or 1 as well as 27 or 28", () => {
    const vector = EVM_VECTORS[0];
    if (!vector) throw new Error("no vector");
    const signature = bytesOf(vector.signature);
    signature[V_INDEX] = (signature[V_INDEX] ?? 0) - 27;
    expect(recoverAddress(vector.message, signature)).toEqual({ ok: true, value: vector.address });
  });

  it("accepts the high-s twin of a signature, which wallets in the wild produce", () => {
    const vector = EVM_VECTORS[0];
    if (!vector) throw new Error("no vector");
    const signature = bytesOf(vector.signature);
    const twin = signature.slice();
    twin.set(fromBig(SECP256K1_ORDER - toBig(signature.slice(S_START, V_INDEX))), S_START);
    twin[V_INDEX] = (signature[V_INDEX] ?? 0) === 27 ? 28 : 27;
    expect(recoverAddress(vector.message, twin)).toEqual({ ok: true, value: vector.address });
  });

  it("refuses a zero r, a wrong length and an impossible v", () => {
    const vector = EVM_VECTORS[0];
    if (!vector) throw new Error("no vector");
    const signature = bytesOf(vector.signature);
    const zeroR = signature.slice();
    zeroR.fill(0, 0, S_START);
    expect(recoverAddress(vector.message, zeroR)).toEqual({ ok: false, problem: "bad-range" });
    expect(recoverAddress(vector.message, signature.slice(0, 64))).toEqual({
      ok: false,
      problem: "bad-length",
    });
    const badV = signature.slice();
    badV[V_INDEX] = 29;
    expect(recoverAddress(vector.message, badV)).toEqual({ ok: false, problem: "bad-v" });
  });

  it("recovers a different address when the text differs", () => {
    const vector = EVM_VECTORS[0];
    if (!vector) throw new Error("no vector");
    const result = recoverAddress(`${vector.message}!`, bytesOf(vector.signature));
    expect(result.ok && result.value !== vector.address).toBe(true);
  });
});

describe("test signer", () => {
  it("matches the independent signature and address of the first vector", () => {
    const vector = EVM_VECTORS[0];
    if (!vector) throw new Error("no vector");
    expect(addressOfKey(KEY_A)).toBe(vector.address);
    expect(signPersonalMessage(KEY_A, vector.message)).toEqual(bytesOf(vector.signature));
  });
});

describe("toChecksumAddress and personalSignDigest", () => {
  it("applies EIP-55 casing to a lowercase address", () => {
    const vector = EVM_VECTORS[0];
    if (!vector) throw new Error("no vector");
    expect(toChecksumAddress(bytesOf(vector.address.toLowerCase()))).toBe(vector.address);
  });

  it.each([
    ["♥", "1a142bae50749d8d11798d3dba3f77089d9d56bb5b78d3fa7554d30a615cc25b"],
    ["héllo wörld ♥ 🌍", "2b3129c53f484182e0cdab55aab8b5c57f791b31b0d02c055d0fdbfeccfd8f53"],
  ])("prefixes the byte length of %j, matching ethers hashMessage", (message, digest) => {
    expect(toHex(personalSignDigest(message))).toBe(digest);
  });
});

describe("publicKeyOfSignature", () => {
  it("recovers the signer's 64-byte x || y public key from a personal_sign signature", () => {
    const signature = signPersonalMessage(KEY_A, "anything");
    const key = fromHex(KEY_A) ?? new Uint8Array();
    expect(publicKeyOfSignature("anything", signature)).toEqual({
      ok: true,
      value: uncompressedPublicKey(key),
    });
    expect(publicKeyOfSignature("anything", signature.slice(1))).toEqual({
      ok: false,
      problem: "bad-length",
    });
  });
});
