import { secp256k1 } from "@noble/curves/secp256k1.js";
import { keccak_256 } from "@noble/hashes/sha3.js";
import { ADDRESS_BYTES, fromHex, personalSignDigest, toChecksumAddress } from "../../src/protocol";

const RECOVERY_OFFSET = 27;
const UNCOMPRESSED_PREFIX_BYTES = 1;

/** Signs `text` as an EIP-191 personal_sign with a hex private key; returns `r || s || v` with v 27 or 28. */
export function signPersonalMessage(privateKeyHex: string, text: string): Uint8Array {
  const key = fromHex(privateKeyHex);
  if (key === null) {
    throw new Error("private key is not hex");
  }
  const recovered = secp256k1.sign(personalSignDigest(text), key, {
    prehash: false,
    format: "recovered",
  });
  const signature = new Uint8Array(recovered.length);
  signature.set(recovered.slice(1), 0);
  signature[recovered.length - 1] = (recovered[0] ?? 0) + RECOVERY_OFFSET;
  return signature;
}

/** The 64-byte `x || y` public key of a secret key, without the uncompressed-point prefix. */
export function uncompressedPublicKey(secretKey: Uint8Array): Uint8Array {
  return secp256k1.getPublicKey(secretKey, false).slice(UNCOMPRESSED_PREFIX_BYTES);
}

/** The 20-byte Ethereum address of an `x || y` public key: the end of its Keccak-256 hash. */
export function addressOfPublicKey(publicKey: Uint8Array): Uint8Array {
  const hash = keccak_256(publicKey);
  return hash.slice(hash.length - ADDRESS_BYTES);
}

/** The checksummed address of a hex private key. */
export function addressOfKey(privateKeyHex: string) {
  const key = fromHex(privateKeyHex);
  if (key === null) {
    throw new Error("private key is not hex");
  }
  return toChecksumAddress(addressOfPublicKey(uncompressedPublicKey(key)));
}
