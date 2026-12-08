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

function searchedParts(secret: Uint8Array): Uint8Array[] {
  if (secret.length < SCALAR_BYTES) {
    return [secret];
  }
  const parts: Uint8Array[] = [];
  for (let end = secret.length; end >= SCALAR_BYTES; end -= SCALAR_BYTES) {
    parts.push(secret.slice(end - SCALAR_BYTES, end));
  }
  return parts;
}

/**
 * `proof`, or null when it contains any whole scalar of `secrets`. Each secret is read as scalars
 * from its end, so a compact signature gives r and s and a prefixed public key gives x and y. A
 * secret shorter than a scalar is searched for whole, so an empty one withholds every proof.
 */
export function proofFreeOf(proof: Uint8Array, secrets: readonly Uint8Array[]): Uint8Array | null {
  const exposed = secrets.some((secret) =>
    searchedParts(secret).some((part) => containsBytes(proof, part)),
  );
  return exposed ? null : proof;
}
