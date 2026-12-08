import { SCALAR_BYTES } from "./wire";

/** Whether `needle` occurs in `haystack` as one unbroken run of bytes. */
export function containsBytes(haystack: Uint8Array, needle: Uint8Array): boolean {
  const lastStart = haystack.length - needle.length;
  for (let start = 0; start <= lastStart; start += 1) {
    if (needle.every((byte, offset) => haystack[start + offset] === byte)) {
      return true;
    }
  }
  return false;
}

/**
 * `proof`, or null when it contains any whole scalar of `secrets`. Each secret is read as scalars
 * from its end, so a compact signature gives r and s and a prefixed public key gives x and y.
 */
export function proofFreeOf(proof: Uint8Array, secrets: readonly Uint8Array[]): Uint8Array | null {
  for (const secret of secrets) {
    for (let end = secret.length; end >= SCALAR_BYTES; end -= SCALAR_BYTES) {
      if (containsBytes(proof, secret.slice(end - SCALAR_BYTES, end))) {
        return null;
      }
    }
  }
  return proof;
}
