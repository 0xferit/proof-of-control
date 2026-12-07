import {
  type Address,
  type Challenge,
  createChallenge,
  type LifetimeCode,
} from "../../src/protocol";
import { addressOfKey } from "./sign";

export const KEY_A = "0x4c0883a69102937d6231471b5dbb6204fe5129617082792ae468d01a3f362318";
export const KEY_B = "0x0123456789012345678901234567890123456789012345678901234567890123";
const SITE_HOST = "proof.example";
export const SITE = { host: SITE_HOST, origin: `https://${SITE_HOST}` };
export const CREATED_AT = 1796637000;

export function newRequest(
  overrides: {
    expected?: Address | null;
    lifetime?: LifetimeCode;
    name?: string;
    reason?: string;
  } = {},
): { challenge: Challenge; secret: Uint8Array } {
  return createChallenge(
    {
      name: overrides.name ?? "Alice's Bakery",
      reason: overrides.reason ?? "Before a payment",
      expected: overrides.expected === undefined ? addressOfKey(KEY_A) : overrides.expected,
      lifetime: overrides.lifetime ?? 2,
    },
    CREATED_AT,
  );
}

export function must<T>(value: T | undefined | null): T {
  if (value === undefined || value === null) {
    throw new Error("expected a value in test");
  }
  return value;
}
