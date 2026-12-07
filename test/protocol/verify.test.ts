import { describe, expect, it } from "vitest";
import {
  type Address,
  type Challenge,
  checkFreshness,
  expiresAt,
  messageToSign,
  type Plaintext,
  PROOF_NAMESPACE,
  verifyAnswer,
} from "../../src/protocol";
import { KEY_A, KEY_B, newRequest, SITE } from "../support/fixtures";
import { addressOfKey, signPersonalMessage } from "../support/sign";

const CHAIN_ID = 1;

function proofFor(challenge: Challenge, key: string, text?: string, chainId = CHAIN_ID): Plaintext {
  const address = addressOfKey(key);
  const signed = text ?? messageToSign(challenge, { address, chainId: CHAIN_ID }, SITE);
  return {
    kind: "proof",
    namespace: PROOF_NAMESPACE,
    chainId,
    address,
    signature: signPersonalMessage(key, signed),
  };
}

describe("verifyAnswer", () => {
  it("signs off a proof from the named wallet", () => {
    const { challenge } = newRequest();
    const verdict = verifyAnswer(
      challenge,
      proofFor(challenge, KEY_A),
      SITE,
      challenge.createdAt + 5,
    );
    expect(verdict).toEqual({ kind: "signed", address: addressOfKey(KEY_A) });
  });

  it("only says answered, never signed, in open mode", () => {
    const { challenge } = newRequest({ expected: null });
    const verdict = verifyAnswer(challenge, proofFor(challenge, KEY_B), SITE, challenge.createdAt);
    expect(verdict).toEqual({ kind: "answered", address: addressOfKey(KEY_B) });
  });

  it("reports a different wallet, flagging a look-alike at 3 shared leading characters", () => {
    const named = addressOfKey(KEY_A);
    const lookAlike = `0x${addressOfKey(KEY_B).slice(2, 5)}${"1".repeat(37)}` as Address;
    const different = newRequest({ expected: addressOfKey(KEY_A) });
    const alike = newRequest({ expected: lookAlike });
    expect(
      verifyAnswer(different.challenge, proofFor(different.challenge, KEY_B), SITE, CREATED),
    ).toEqual({
      kind: "other-wallet",
      expected: named,
      actual: addressOfKey(KEY_B),
      lookAlike: false,
    });
    expect(
      verifyAnswer(alike.challenge, proofFor(alike.challenge, KEY_B), SITE, CREATED),
    ).toMatchObject({
      kind: "other-wallet",
      lookAlike: true,
    });
  });

  it("decides lateness at exactly the clock tolerance", () => {
    const { challenge } = newRequest();
    const proof = proofFor(challenge, KEY_A);
    const limit = expiresAt(challenge) + 300;
    expect(verifyAnswer(challenge, proof, SITE, limit).kind).toBe("signed");
    expect(verifyAnswer(challenge, proof, SITE, limit + 1)).toEqual({
      kind: "late",
      address: addressOfKey(KEY_A),
    });
  });

  it("calls a damaged, foreign or relocated signature unchecked", () => {
    const { challenge } = newRequest();
    const good = proofFor(challenge, KEY_A);
    if (good.kind !== "proof") throw new Error("expected a proof");
    const flipped = good.signature.slice();
    flipped[10] = (flipped[10] ?? 0) ^ 1;
    const otherText = proofFor(challenge, KEY_A, "a different text");
    const otherSite = verifyAnswer(
      challenge,
      good,
      { host: "evil.example", origin: "https://evil.example" },
      CREATED,
    );
    const otherChain = proofFor(challenge, KEY_A, undefined, 10);
    expect(verifyAnswer(challenge, { ...good, signature: flipped }, SITE, CREATED)).toEqual({
      kind: "unchecked",
    });
    expect(verifyAnswer(challenge, otherText, SITE, CREATED)).toEqual({ kind: "unchecked" });
    expect(otherSite).toEqual({ kind: "unchecked" });
    expect(verifyAnswer(challenge, otherChain, SITE, CREATED)).toEqual({ kind: "unchecked" });
  });

  it("passes a notice through without claiming any address", () => {
    const { challenge } = newRequest();
    expect(
      verifyAnswer(challenge, { kind: "notice", reason: "smart-wallet" }, SITE, CREATED),
    ).toEqual({
      kind: "notice",
      reason: "smart-wallet",
    });
  });
});

const CREATED = newRequest().challenge.createdAt + 5;

describe("checkFreshness", () => {
  it("allows 300 seconds of skew either way and no more", () => {
    const { challenge } = newRequest();
    const { createdAt } = challenge;
    expect(checkFreshness(challenge, createdAt - 300)).toBe("ok");
    expect(checkFreshness(challenge, createdAt - 301)).toBe("future");
    expect(checkFreshness(challenge, expiresAt(challenge) + 300)).toBe("ok");
    expect(checkFreshness(challenge, expiresAt(challenge) + 301)).toBe("expired");
  });
});
