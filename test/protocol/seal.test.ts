import { describe, expect, it } from "vitest";
import {
  openAnswer,
  type Plaintext,
  PROOF_NAMESPACE,
  readToken,
  requestIdOf,
  sealAnswer,
} from "../../src/protocol";
import { KEY_A, newRequest } from "../support/fixtures";
import { addressOfKey, signPersonalMessage } from "../support/sign";

const proof: Plaintext = {
  kind: "proof",
  namespace: PROOF_NAMESPACE,
  chainId: 10,
  address: addressOfKey(KEY_A),
  signature: signPersonalMessage(KEY_A, "anything"),
};

describe("sealed answers", () => {
  it("round trips a proof and a notice", async () => {
    const { challenge, secret } = newRequest();
    for (const plaintext of [proof, { kind: "notice", reason: "smart-wallet" } as const]) {
      const sealed = await sealAnswer(challenge, plaintext);
      expect(await openAnswer(sealed, challenge, secret)).toEqual({ ok: true, value: plaintext });
    }
  });

  it("is unreadable after changing any single part of the envelope", async () => {
    const { challenge, secret } = newRequest();
    const sealed = await sealAnswer(challenge, proof);
    const parts = { ephemeralKey: 5, iv: 40, ciphertext: 60, tag: sealed.length - 3 };
    for (const [part, index] of Object.entries(parts)) {
      const tampered = sealed.slice();
      tampered[index] = (tampered[index] ?? 0) ^ 1;
      expect(await openAnswer(tampered, challenge, secret), part).toEqual({
        ok: false,
        problem: "unreadable",
      });
    }
    expect(await openAnswer(sealed.slice(0, 20), challenge, secret)).toEqual({
      ok: false,
      problem: "unreadable",
    });
  });

  it("is unreadable with another request's secret or challenge", async () => {
    const mine = newRequest();
    const other = newRequest();
    const sealed = await sealAnswer(mine.challenge, proof);
    expect(await openAnswer(sealed, mine.challenge, other.secret)).toEqual({
      ok: false,
      problem: "unreadable",
    });
    expect(await openAnswer(sealed, other.challenge, mine.secret)).toEqual({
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
