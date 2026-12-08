import { compareAddresses } from "./address";
import { isExpired } from "./challenge";
import { personalSignDigest } from "./evm";
import { fromHex } from "./hex";
import { messageToSign } from "./siwe";
import type { Challenge, Plaintext, ProofVerifier, Site, Verdict } from "./types";

/** Whether a verdict is a result worth keeping, as opposed to a failure to read or check. */
export function isConclusive(verdict: Verdict): boolean {
  return !["unchecked", "unreadable", "newer-version"].includes(verdict.kind);
}

/**
 * Judges one opened answer. The signed text is rebuilt from the requester's own challenge and
 * this page's location plus the signer's claimed address and chain id; `verifyProof` must accept
 * a proof that the claimed address signed that text, so a proof of any other statement is
 * `unchecked`. `observedAt` is when the answer was observed, in Unix seconds: the relay's receipt time for a relayed answer, the time the requester gave the page an answer file.
 */
export function verifyAnswer(
  challenge: Challenge,
  plaintext: Plaintext,
  site: Site,
  observedAt: number,
  verifyProof: ProofVerifier,
): Verdict {
  if (plaintext.kind === "notice") {
    return { kind: "notice", reason: plaintext.reason };
  }
  const text = messageToSign(
    challenge,
    { address: plaintext.address, chainId: plaintext.chainId },
    site,
  );
  const address = plaintext.address;
  const addressBytes = fromHex(address);
  if (
    addressBytes === null ||
    !verifyProof({
      digest: personalSignDigest(text),
      address: addressBytes,
      proof: plaintext.proof,
    })
  ) {
    return { kind: "unchecked" };
  }
  if (challenge.expected !== null) {
    const comparison = compareAddresses(challenge.expected, address);
    if (!comparison.same) {
      return {
        kind: "other-wallet",
        expected: challenge.expected,
        actual: address,
        lookAlike: comparison.lookAlike,
      };
    }
  }
  if (isExpired(challenge, observedAt)) {
    return { kind: "late", address };
  }
  return challenge.expected === null ? { kind: "answered", address } : { kind: "signed", address };
}
