import { expiresAt } from "./challenge";
import { toHex } from "./hex";
import { MILLISECONDS_PER_SECOND } from "./policy";
import type { Address, Challenge, Site } from "./types";

const SUBSECOND_SUFFIX = /\.\d{3}Z$/;

function iso(unixSeconds: number): string {
  return new Date(unixSeconds * MILLISECONDS_PER_SECOND)
    .toISOString()
    .replace(SUBSECOND_SUFFIX, "Z");
}

/** The line of the signed text that names the requester; wallets show it to the signer. */
export function headline(name: string): string {
  return `Proof of wallet control for ${name}`;
}

/**
 * The only definition of the text a wallet shows and signs: an EIP-4361 (Sign-In with Ethereum)
 * message. The text is frozen under version 1 of the link format; changing it needs version 2.
 */
export function messageToSign(
  challenge: Challenge,
  signer: { address: Address; chainId: number },
  site: Site,
): string {
  return messageSample(challenge, signer, site);
}

/**
 * The text of `messageToSign` with any text on the address line, for showing a sample before the
 * signer's address is known.
 */
export function messageSample(
  challenge: Challenge,
  signer: { address: string; chainId: number },
  site: Site,
): string {
  return [
    `${site.host} wants you to sign in with your Ethereum account:`,
    signer.address,
    "",
    `${headline(challenge.name)} (name not verified). Reason: ${challenge.reason}. This is not a login or a payment and cannot move funds.`,
    "",
    `URI: ${site.origin}`,
    "Version: 1",
    `Chain ID: ${signer.chainId}`,
    `Nonce: ${toHex(challenge.requestId)}`,
    `Issued At: ${iso(challenge.createdAt)}`,
    `Expiration Time: ${iso(expiresAt(challenge))}`,
  ].join("\n");
}
