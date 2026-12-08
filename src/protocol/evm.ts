import { secp256k1 } from "@noble/curves/secp256k1.js";
import { keccak_256 } from "@noble/hashes/sha3.js";
import { HEX_PREFIX, HEX_RADIX, toHex, toPrefixedHex } from "./hex";
import { fail, ok, type Result } from "./result";
import type { Address } from "./types";
import { ADDRESS_BYTES, COMPACT_SIGNATURE_BYTES, SCALAR_BYTES, SIGNATURE_BYTES } from "./wire";

const RECOVERY_BYTE_INDEX = SIGNATURE_BYTES - 1;
const LEGACY_V_OFFSET = 27;
const MAX_RECOVERY_ID = 1;
const UNCOMPRESSED_POINT_TAG_BYTES = 1;
const NIBBLE_THRESHOLD = 8;
const PERSONAL_SIGN_PREFIX = "\x19Ethereum Signed Message:\n";

const textEncoder = new TextEncoder();

export type SignatureProblem = "bad-length" | "bad-v" | "bad-range" | "no-recovery";

/** Keccak-256 as used by Ethereum (not NIST SHA3-256). */
export function keccak256(bytes: Uint8Array): Uint8Array {
  return keccak_256(bytes);
}

/** The EIP-55 mixed-case form of a 20 byte address. */
export function toChecksumAddress(bytes: Uint8Array): Address {
  const lower = toHex(bytes);
  const hash = toHex(keccak256(textEncoder.encode(lower)));
  let checksummed = "";
  for (let index = 0; index < lower.length; index += 1) {
    const character = lower.charAt(index);
    const nibble = Number.parseInt(hash.charAt(index), HEX_RADIX);
    checksummed += nibble >= NIBBLE_THRESHOLD ? character.toUpperCase() : character;
  }
  return `${HEX_PREFIX}${checksummed}`;
}

/** The digest an EIP-191 `personal_sign` signs: keccak256 of the prefixed UTF-8 message. */
export function personalSignDigest(text: string): Uint8Array {
  const message = textEncoder.encode(text);
  const prefix = textEncoder.encode(`${PERSONAL_SIGN_PREFIX}${message.length}`);
  const prefixed = new Uint8Array(prefix.length + message.length);
  prefixed.set(prefix);
  prefixed.set(message, prefix.length);
  return keccak256(prefixed);
}

/**
 * Recovers the signing address of a 65 byte `r || s || v` personal_sign signature over `text`.
 * `v` may be 27, 28, 0 or 1. A high `s` is accepted because wallets in the wild produce it.
 */
export function recoverAddress(
  text: string,
  signature: Uint8Array,
): Result<Address, SignatureProblem> {
  return recoverAddressOfDigest(personalSignDigest(text), signature);
}

/** The 64 byte `r || s` part of a 65 byte `r || s || v` signature. */
export function compactSignature(signature: Uint8Array): Uint8Array {
  return signature.slice(0, COMPACT_SIGNATURE_BYTES);
}

/** Recovers the signing address of a 65 byte `r || s || v` signature over a 32 byte digest. */
export function recoverAddressOfDigest(
  digest: Uint8Array,
  signature: Uint8Array,
): Result<Address, SignatureProblem> {
  const publicKey = recoverPublicKeyOfDigest(digest, signature);
  if (!publicKey.ok) {
    return publicKey;
  }
  const hash = keccak256(publicKey.value);
  return ok(toChecksumAddress(hash.slice(hash.length - ADDRESS_BYTES)));
}

/** The signer's 64 byte `x || y` public key, recovered from a personal_sign signature over `text`. */
export function publicKeyOfSignature(
  text: string,
  signature: Uint8Array,
): Result<Uint8Array, SignatureProblem> {
  return recoverPublicKeyOfDigest(personalSignDigest(text), signature);
}

function recoverPublicKeyOfDigest(
  digest: Uint8Array,
  signature: Uint8Array,
): Result<Uint8Array, SignatureProblem> {
  if (signature.length !== SIGNATURE_BYTES) {
    return fail("bad-length");
  }
  const v = signature[RECOVERY_BYTE_INDEX] ?? 0;
  const recoveryId = v >= LEGACY_V_OFFSET ? v - LEGACY_V_OFFSET : v;
  if (recoveryId > MAX_RECOVERY_ID) {
    return fail("bad-v");
  }
  const compact = compactSignature(signature);
  const r = BigInt(toPrefixedHex(compact.slice(0, SCALAR_BYTES)));
  const s = BigInt(toPrefixedHex(compact.slice(SCALAR_BYTES)));
  const order = secp256k1.Point.CURVE().n;
  if (r < 1n || r >= order || s < 1n || s >= order) {
    return fail("bad-range");
  }
  try {
    const recovered = secp256k1.Signature.fromBytes(compact, "compact")
      .addRecoveryBit(recoveryId)
      .recoverPublicKey(digest);
    return ok(recovered.toBytes(false).slice(UNCOMPRESSED_POINT_TAG_BYTES));
  } catch {
    return fail("no-recovery");
  }
}
