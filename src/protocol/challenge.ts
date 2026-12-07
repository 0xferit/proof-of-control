import { CLOCK_TOLERANCE_SECONDS, LIFETIME_SECONDS } from "./policy";
import { generateSecret, publicKeyOf, requestIdOfSecret } from "./seal";
import type { Address, Challenge, LifetimeCode } from "./types";

export type ChallengeInput = {
  name: string;
  reason: string;
  expected: Address | null;
  lifetime: LifetimeCode;
};

/** Unix seconds at which a challenge nominally expires; `isExpired` adds the clock tolerance. */
export function expiresAt(challenge: Challenge): number {
  return challenge.createdAt + LIFETIME_SECONDS[challenge.lifetime];
}

/** Whether `now` is past the expiry plus `CLOCK_TOLERANCE_SECONDS` of clock skew. */
export function isExpired(challenge: Challenge, now: number): boolean {
  return now > expiresAt(challenge) + CLOCK_TOLERANCE_SECONDS;
}

/**
 * Starts a request: a fresh X25519 secret that only the requester keeps, and the public
 * challenge derived from it. `name` and `reason` must already be `cleanText` output.
 */
export function createChallenge(
  input: ChallengeInput,
  now: number,
): { challenge: Challenge; secret: Uint8Array } {
  const secret = generateSecret();
  const challenge: Challenge = {
    createdAt: now,
    lifetime: input.lifetime,
    requesterKey: publicKeyOf(secret),
    requestId: requestIdOfSecret(secret),
    expected: input.expected,
    name: input.name,
    reason: input.reason,
  };
  return { challenge, secret };
}

/** Whether the request is usable now, tolerating `CLOCK_TOLERANCE_SECONDS` of clock skew. */
export function checkFreshness(challenge: Challenge, now: number): "ok" | "expired" | "future" {
  if (challenge.createdAt > now + CLOCK_TOLERANCE_SECONDS) {
    return "future";
  }
  return isExpired(challenge, now) ? "expired" : "ok";
}
