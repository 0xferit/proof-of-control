import type { HEX_PREFIX } from "./hex";
import type { LIFETIME_SECONDS, PROOF_NAMESPACE, SIGNER_NOTICE_REASONS } from "./policy";

/** An Ethereum address; the type checks only the `0x` prefix, and producers must emit EIP-55 form. */
export type Address = `${typeof HEX_PREFIX}${string}`;

/** Wire code for a request lifetime; the codes are the keys of `LIFETIME_SECONDS`. */
export type LifetimeCode = keyof typeof LIFETIME_SECONDS;

/** Everything the signer needs to rebuild the text and seal an answer to the requester. */
export type Challenge = {
  createdAt: number;
  lifetime: LifetimeCode;
  requesterKey: Uint8Array;
  requestId: Uint8Array;
  expected: Address | null;
  name: string;
  reason: string;
};

/** Why a signer sent a notice instead of a proof; see `SIGNER_NOTICE_REASONS`. */
export type NoticeReason = (typeof SIGNER_NOTICE_REASONS)[number];

/** Decrypted content of a sealed answer. */
export type Plaintext =
  | {
      kind: "proof";
      namespace: typeof PROOF_NAMESPACE;
      chainId: number;
      address: Address;
      proof: Uint8Array;
    }
  | { kind: "notice"; reason: NoticeReason };

/** Checks that `proof` shows the key behind `address` signed `digest`. */
export type ProofVerifier = (input: {
  digest: Uint8Array;
  address: Uint8Array;
  proof: Uint8Array;
}) => boolean;

/** Decoded content of a link code. */
export type Link =
  | { type: "challenge"; challenge: Challenge }
  | { type: "private"; challenge: Challenge; secret: Uint8Array }
  | { type: "answer"; requestId: Challenge["requestId"]; envelope: Uint8Array };

/** What the requester's page concludes about one answer. */
export type Verdict =
  | { kind: "signed"; address: Address }
  | { kind: "answered"; address: Address }
  | { kind: "other-wallet"; expected: Address; actual: Address; lookAlike: boolean }
  | { kind: "late"; address: Address }
  | { kind: "notice"; reason: NoticeReason }
  | { kind: "unchecked" }
  | { kind: "unreadable" }
  | { kind: "newer-version" };

/** The page's own location, as it appears in the signed text. */
export type Site = { host: string; origin: string };
