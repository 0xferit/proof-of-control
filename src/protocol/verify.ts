import { compareAddresses } from "./address";
import { isExpired } from "./challenge";
import { recoverAddress } from "./evm";
import { messageToSign } from "./siwe";
import type { Challenge, Plaintext, Site, Verdict } from "./types";

/** Whether a verdict is a result worth keeping, as opposed to a failure to read or check. */
export function isConclusive(verdict: Verdict): boolean {
  return !["unchecked", "unreadable", "newer-version"].includes(verdict.kind);
}

/**
 * Judges one opened answer. The signed text is rebuilt from the requester's own challenge and
 * this page's location plus the signer's claimed address and chain id, so a signature over any
 * other text is `unchecked`. `observedAt` is when the answer was observed, in Unix seconds: the relay's receipt time for a relayed answer, the requester's check time for a pasted one.
 */
export function verifyAnswer(
  challenge: Challenge,
  plaintext: Plaintext,
  site: Site,
  observedAt: number,
): Verdict {
  if (plaintext.kind === "notice") {
    return { kind: "notice", reason: plaintext.reason };
  }
  const text = messageToSign(
    challenge,
    { address: plaintext.address, chainId: plaintext.chainId },
    site,
  );
  const recovered = recoverAddress(text, plaintext.signature);
  if (!recovered.ok || recovered.value !== plaintext.address) {
    return { kind: "unchecked" };
  }
  const address = plaintext.address;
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
