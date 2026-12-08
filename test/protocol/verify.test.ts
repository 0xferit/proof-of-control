import { describe, expect, it } from "vitest";
import {
  type Address,
  type Challenge,
  checkFreshness,
  expiresAt,
  fromHex,
  messageToSign,
  type Plaintext,
  PROOF_NAMESPACE,
  type ProofVerifier,
  personalSignDigest,
  type Site,
  verifyAnswer,
} from "../../src/protocol";
import { KEY_A, KEY_B, newRequest, SITE } from "../support/fixtures";
import { addressOfKey } from "../support/sign";

const CHAIN_ID = 1;
const DAMAGED_BYTE = 10;

function proofOfStatement(digest: Uint8Array, address: Uint8Array): Uint8Array {
  return new Uint8Array([...digest, ...address]);
}

const fakeVerifier: ProofVerifier = ({ digest, address, proof }) => {
  const expected = proofOfStatement(digest, address);
  return expected.length === proof.length && expected.every((byte, index) => proof[index] === byte);
};

function proofFor(
  challenge: Challenge,
  key: string,
  site: Site = SITE,
  chainId = CHAIN_ID,
): Plaintext {
  const address = addressOfKey(key);
  const digest = personalSignDigest(messageToSign(challenge, { address, chainId }, site));
  return {
    kind: "proof",
    namespace: PROOF_NAMESPACE,
    chainId,
    address,
    proof: proofOfStatement(digest, fromHex(address) ?? new Uint8Array()),
  };
}

const judge = (challenge: Challenge, plaintext: Plaintext, observedAt: number) =>
  verifyAnswer(challenge, plaintext, SITE, observedAt, fakeVerifier);

describe("verifyAnswer", () => {
  it("signs off a proof from the named wallet", () => {
    const { challenge } = newRequest();
    expect(judge(challenge, proofFor(challenge, KEY_A), challenge.createdAt + 5)).toEqual({
      kind: "signed",
      address: addressOfKey(KEY_A),
    });
  });

  it("only says answered, never signed, in open mode", () => {
    const { challenge } = newRequest({ expected: null });
    expect(judge(challenge, proofFor(challenge, KEY_B), challenge.createdAt)).toEqual({
      kind: "answered",
      address: addressOfKey(KEY_B),
    });
  });

  it("reports a different wallet, flagging a look-alike at 3 shared leading characters", () => {
    const named = addressOfKey(KEY_A);
    const lookAlike = `0x${addressOfKey(KEY_B).slice(2, 5)}${"1".repeat(37)}` as Address;
    const different = newRequest({ expected: addressOfKey(KEY_A) });
    const alike = newRequest({ expected: lookAlike });
    expect(judge(different.challenge, proofFor(different.challenge, KEY_B), CREATED)).toEqual({
      kind: "other-wallet",
      expected: named,
      actual: addressOfKey(KEY_B),
      lookAlike: false,
    });
    expect(judge(alike.challenge, proofFor(alike.challenge, KEY_B), CREATED)).toMatchObject({
      kind: "other-wallet",
      lookAlike: true,
    });
  });

  it("decides lateness at exactly the clock tolerance", () => {
    const { challenge } = newRequest();
    const proof = proofFor(challenge, KEY_A);
    const limit = expiresAt(challenge) + 300;
    expect(judge(challenge, proof, limit).kind).toBe("signed");
    expect(judge(challenge, proof, limit + 1)).toEqual({
      kind: "late",
      address: addressOfKey(KEY_A),
    });
  });

  it("calls an answer unchecked when its proof fails", () => {
    const { challenge } = newRequest();
    const good = proofFor(challenge, KEY_A);
    if (good.kind !== "proof") throw new Error("expected a proof");
    const damaged = good.proof.slice();
    damaged[DAMAGED_BYTE] = (damaged[DAMAGED_BYTE] ?? 0) ^ 1;
    const otherSite = proofFor(challenge, KEY_A, {
      host: "evil.example",
      origin: "https://evil.example",
    });
    const otherChain = proofFor(challenge, KEY_A, SITE, 10);
    if (otherChain.kind !== "proof") throw new Error("expected a proof");
    expect(judge(challenge, { ...good, proof: damaged }, CREATED)).toEqual({ kind: "unchecked" });
    expect(judge(challenge, otherSite, CREATED)).toEqual({ kind: "unchecked" });
    expect(judge(challenge, { ...good, proof: otherChain.proof }, CREATED)).toEqual({
      kind: "unchecked",
    });
  });

  it("calls a malformed claimed address unchecked without asking the verifier", () => {
    const { challenge } = newRequest();
    const good = proofFor(challenge, KEY_A);
    if (good.kind !== "proof") throw new Error("expected a proof");
    let asked = false;
    const verdict = verifyAnswer(
      challenge,
      { ...good, address: "0xnot-hex" },
      SITE,
      CREATED,
      () => {
        asked = true;
        return true;
      },
    );
    expect(verdict).toEqual({ kind: "unchecked" });
    expect(asked).toBe(false);
  });

  it("passes the rebuilt digest and claimed address to the verifier", () => {
    const { challenge } = newRequest();
    const plaintext = proofFor(challenge, KEY_A);
    if (plaintext.kind !== "proof") throw new Error("expected a proof");
    const seen: Parameters<ProofVerifier>[0][] = [];
    verifyAnswer(challenge, plaintext, SITE, CREATED, (input) => {
      seen.push(input);
      return true;
    });
    const text = messageToSign(challenge, { address: plaintext.address, chainId: CHAIN_ID }, SITE);
    expect(seen).toEqual([
      {
        digest: personalSignDigest(text),
        address: fromHex(plaintext.address),
        proof: plaintext.proof,
      },
    ]);
  });

  it("passes a notice through without claiming any address", () => {
    const { challenge } = newRequest();
    expect(judge(challenge, { kind: "notice", reason: "smart-wallet" }, CREATED)).toEqual({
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
