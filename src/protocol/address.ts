import { toChecksumAddress } from "./evm";
import { fromHex, HEX_DIGITS_ONLY, HEX_PREFIX } from "./hex";
import { LOOKALIKE_MATCH_CHARS } from "./policy";
import { fail, ok, type Result } from "./result";
import type { Address } from "./types";
import { ADDRESS_HEX_CHARS } from "./wire";

const NAME_WITH_DOT = /^[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$/;

export type AddressProblem =
  | "empty"
  | "not-hex"
  | "bad-length"
  | "bad-checksum"
  | "name-not-supported";

/**
 * Reads an address a person typed or pasted and returns it in EIP-55 form. All lowercase carries
 * no checksum to verify and is accepted; mixed case must match its checksum, so a typo in a
 * copied address is refused.
 */
export function parseAddress(raw: string): Result<Address, AddressProblem> {
  const text = raw.trim();
  if (text === "") {
    return fail("empty");
  }
  if (NAME_WITH_DOT.test(text) && !text.startsWith(HEX_PREFIX)) {
    return fail("name-not-supported");
  }
  const digits = text.slice(HEX_PREFIX.length);
  if (!text.startsWith(HEX_PREFIX) || !HEX_DIGITS_ONLY.test(digits)) {
    return fail("not-hex");
  }
  if (digits.length !== ADDRESS_HEX_CHARS) {
    return fail("bad-length");
  }
  const bytes = fromHex(digits);
  if (bytes === null) {
    return fail("not-hex");
  }
  const checksummed = toChecksumAddress(bytes);
  const isLowercase = digits === digits.toLowerCase();
  return isLowercase || checksummed === text ? ok(checksummed) : fail("bad-checksum");
}

export type AddressComparison = {
  same: boolean;
  lookAlike: boolean;
  /** Positions in the 42 character `0x` form where the two addresses differ. */
  differingIndexes: number[];
};

function sharedEdge(first: string, second: string, fromEnd: boolean): number {
  let shared = 0;
  while (shared < ADDRESS_HEX_CHARS) {
    const index = fromEnd ? first.length - 1 - shared : HEX_PREFIX.length + shared;
    if (first.charAt(index) !== second.charAt(index)) {
      break;
    }
    shared += 1;
  }
  return shared;
}

/** Compares two addresses ignoring case; flags different wallets that share a visible edge. */
export function compareAddresses(expected: Address, actual: Address): AddressComparison {
  const first = expected.toLowerCase();
  const second = actual.toLowerCase();
  const differingIndexes: number[] = [];
  for (let index = HEX_PREFIX.length; index < first.length; index += 1) {
    if (first.charAt(index) !== second.charAt(index)) {
      differingIndexes.push(index);
    }
  }
  const same = differingIndexes.length === 0;
  const lookAlike =
    !same &&
    (sharedEdge(first, second, false) >= LOOKALIKE_MATCH_CHARS ||
      sharedEdge(first, second, true) >= LOOKALIKE_MATCH_CHARS);
  return { same, lookAlike, differingIndexes };
}
