import { describe, expect, it } from "vitest";
import {
  BYTES_PER_KIB,
  openReply,
  type Plaintext,
  PROOF_NAMESPACE,
  REPLY_MAX_BYTES,
  readToken,
  requestIdOf,
  sealReply,
} from "../../src/protocol";
import { sealBytes } from "../../src/protocol/seal";
import { KEY_A, newRequest } from "../support/fixtures";
import { addressOfKey } from "../support/sign";

const WASM_PROOF_BYTES = 292 * BYTES_PER_KIB;
const BYTE_PATTERN_PERIOD = 251;
const VERSION_ONE = 1;
const CURRENT_VERSION = 2;
const NEWER_VERSION = 3;
const KIND_PROOF = 1;
const NAMESPACE_EIP155 = 1;

function proofOfLength(length: number): Extract<Plaintext, { kind: "proof" }> {
  return {
    kind: "proof",
    namespace: PROOF_NAMESPACE,
    chainId: 10,
    address: addressOfKey(KEY_A),
    proof: new Uint8Array(length).map((_, index) => index % BYTE_PATTERN_PERIOD),
  };
}

const proof = proofOfLength(64);

describe("sealed replies", () => {
  it("round trips a proof and a notice", async () => {
    const { challenge, secret } = newRequest();
    for (const plaintext of [proof, { kind: "notice", reason: "smart-wallet" } as const]) {
      const sealed = await sealReply(challenge, plaintext);
      expect(await openReply(sealed, challenge, secret)).toEqual({ ok: true, value: plaintext });
    }
  });

  it("round-trips a version 2 proof reply with a 292 KiB proof", async () => {
    const { challenge, secret } = newRequest();
    const large = proofOfLength(WASM_PROOF_BYTES);
    const sealed = await sealReply(challenge, large);
    expect(await openReply(sealed, challenge, secret)).toEqual({ ok: true, value: large });
  });

  it("seals a reply of exactly REPLY_MAX_BYTES and refuses one byte more", async () => {
    const { challenge } = newRequest();
    const overhead = (await sealReply(challenge, proof)).length - proof.proof.length;
    const largest = proofOfLength(REPLY_MAX_BYTES - overhead);
    expect(await sealReply(challenge, largest)).toHaveLength(REPLY_MAX_BYTES);
    await expect(
      sealReply(challenge, proofOfLength(REPLY_MAX_BYTES - overhead + 1)),
    ).rejects.toThrow();
  });

  it("refuses to seal an empty proof", async () => {
    const { challenge } = newRequest();
    await expect(sealReply(challenge, proofOfLength(0))).rejects.toThrow();
  });

  it("reads a version 2 proof reply with no proof bytes as unreadable", async () => {
    const { challenge, secret } = newRequest();
    const header = { version: 1, kind: 1, namespace: 1, chainId: 8, address: 20 };
    const proofless = new Uint8Array(Object.values(header).reduce((sum, bytes) => sum + bytes));
    proofless.set([CURRENT_VERSION, KIND_PROOF, NAMESPACE_EIP155]);
    expect(await openReply(await sealBytes(challenge, proofless), challenge, secret)).toEqual({
      ok: false,
      problem: "unreadable",
    });
  });

  it("reads a version 1 proof as unreadable", async () => {
    const { challenge, secret } = newRequest();
    const versionOneLayout = {
      version: 1,
      kind: 1,
      namespace: 1,
      chainId: 8,
      address: 20,
      signature: 65,
    };
    const versionOne = new Uint8Array(
      Object.values(versionOneLayout).reduce((sum, bytes) => sum + bytes),
    );
    versionOne.set([VERSION_ONE, KIND_PROOF, NAMESPACE_EIP155]);
    expect(await openReply(await sealBytes(challenge, versionOne), challenge, secret)).toEqual({
      ok: false,
      problem: "unreadable",
    });
  });

  it("reads version 3 as newer-version", async () => {
    const { challenge, secret } = newRequest();
    expect(
      await openReply(
        await sealBytes(challenge, new Uint8Array([NEWER_VERSION, KIND_PROOF])),
        challenge,
        secret,
      ),
    ).toEqual({
      ok: false,
      problem: "newer-version",
    });
  });

  it("is unreadable after changing any single part of the envelope", async () => {
    const { challenge, secret } = newRequest();
    const sealed = await sealReply(challenge, proof);
    const parts = { ephemeralKey: 5, iv: 40, ciphertext: 60, tag: sealed.length - 3 };
    for (const [part, index] of Object.entries(parts)) {
      const tampered = sealed.slice();
      tampered[index] = (tampered[index] ?? 0) ^ 1;
      expect(await openReply(tampered, challenge, secret), part).toEqual({
        ok: false,
        problem: "unreadable",
      });
    }
    expect(await openReply(sealed.slice(0, 20), challenge, secret)).toEqual({
      ok: false,
      problem: "unreadable",
    });
  });

  it("is unreadable with another request's secret or challenge", async () => {
    const mine = newRequest();
    const other = newRequest();
    const sealed = await sealReply(mine.challenge, proof);
    expect(await openReply(sealed, mine.challenge, other.secret)).toEqual({
      ok: false,
      problem: "unreadable",
    });
    expect(await openReply(sealed, other.challenge, mine.secret)).toEqual({
      ok: false,
      problem: "unreadable",
    });
  });

  it("derives the public request id from the read token by hashing, so the two differ", () => {
    const { challenge, secret } = newRequest();
    expect(readToken(secret)).toHaveLength(16);
    expect(requestIdOf(readToken(secret))).toEqual(challenge.requestId);
    expect(challenge.requestId).not.toEqual(readToken(secret));
  });
});
