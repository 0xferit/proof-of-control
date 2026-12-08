import { x25519 } from "@noble/curves/ed25519.js";
import { hkdf } from "@noble/hashes/hkdf.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { toChecksumAddress } from "./evm";
import { fromHex } from "./hex";
import { ANSWER_MAX_BYTES, PROOF_NAMESPACE, SIGNER_NOTICE_REASONS } from "./policy";
import { fail, ok, type Result } from "./result";
import type { Challenge, Plaintext } from "./types";
import { ADDRESS_BYTES, INVALID_VERSION, KEY_BYTES, REQUEST_ID_BYTES } from "./wire";

const READ_TOKEN_DOMAIN = "wallet-proof read v1";
const ANSWER_DOMAIN = "wallet-proof answer v1";
const IV_BYTES = 12;
const CHAIN_ID_BYTES = BigUint64Array.BYTES_PER_ELEMENT;
const PLAINTEXT_VERSION = 2;
const KIND_PROOF = 1;
const KIND_NOTICE = 2;
const NAMESPACE_EIP155 = 1;
const VERSION_OFFSET = 0;
const KIND_OFFSET = 1;
const PAYLOAD_OFFSET = KIND_OFFSET + 1;
const NAMESPACE_OFFSET = PAYLOAD_OFFSET;
const REASON_OFFSET = PAYLOAD_OFFSET;
const PROOF_HEADER_BYTES = NAMESPACE_OFFSET + 1;
const NOTICE_BYTES = REASON_OFFSET + 1;
const AES_GCM = "AES-GCM";
const CHAIN_ID_OFFSET = PROOF_HEADER_BYTES;
const ADDRESS_OFFSET = CHAIN_ID_OFFSET + CHAIN_ID_BYTES;
const PROOF_OFFSET = ADDRESS_OFFSET + ADDRESS_BYTES;
const MIN_PROOF_BYTES = 1;
const EPHEMERAL_KEY_OFFSET = 0;
const IV_OFFSET = EPHEMERAL_KEY_OFFSET + KEY_BYTES;
const CIPHERTEXT_OFFSET = IV_OFFSET + IV_BYTES;

const textEncoder = new TextEncoder();

export type OpenProblem = "unreadable" | "newer-version";

function concat(...parts: Uint8Array[]): Uint8Array {
  const joined = new Uint8Array(parts.reduce((total, part) => total + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    joined.set(part, offset);
    offset += part.length;
  }
  return joined;
}

/** A fresh X25519 secret key: a requester's long-term key or a signer's one-time key. */
export function generateSecret(): Uint8Array {
  return x25519.utils.randomSecretKey();
}

/** The X25519 public key for `secret`, published inside the challenge. */
export function publicKeyOf(secret: Uint8Array): Uint8Array {
  return x25519.getPublicKey(secret);
}

/** The 16 byte token that proves the holder of the private link may read a mailbox. */
export function readToken(secret: Uint8Array): Uint8Array {
  return sha256(concat(textEncoder.encode(READ_TOKEN_DOMAIN), secret)).slice(0, REQUEST_ID_BYTES);
}

/** The public request id for a read token; it cannot be reversed into the token. */
export function requestIdOf(token: Uint8Array): Uint8Array {
  return sha256(token).slice(0, REQUEST_ID_BYTES);
}

/** The public request id of the request whose requester secret is `secret`. */
export function requestIdOfSecret(secret: Uint8Array): Uint8Array {
  return requestIdOf(readToken(secret));
}

function answerKey(
  shared: Uint8Array,
  requestId: Uint8Array,
  ephemeral: Uint8Array,
  requester: Uint8Array,
) {
  const info = concat(textEncoder.encode(ANSWER_DOMAIN), ephemeral, requester);
  return hkdf(sha256, shared, requestId, info, KEY_BYTES);
}

function encodePlaintext(plaintext: Plaintext): Uint8Array {
  if (plaintext.kind === "notice") {
    const notice = new Uint8Array(NOTICE_BYTES);
    notice[VERSION_OFFSET] = PLAINTEXT_VERSION;
    notice[KIND_OFFSET] = KIND_NOTICE;
    notice[REASON_OFFSET] = SIGNER_NOTICE_REASONS.indexOf(plaintext.reason);
    return notice;
  }
  const bytes = new Uint8Array(PROOF_OFFSET + plaintext.proof.length);
  const view = new DataView(bytes.buffer);
  bytes[VERSION_OFFSET] = PLAINTEXT_VERSION;
  bytes[KIND_OFFSET] = KIND_PROOF;
  bytes[NAMESPACE_OFFSET] = NAMESPACE_EIP155;
  view.setBigUint64(CHAIN_ID_OFFSET, BigInt(plaintext.chainId));
  bytes.set(fromHex(plaintext.address) ?? new Uint8Array(ADDRESS_BYTES), ADDRESS_OFFSET);
  bytes.set(plaintext.proof, PROOF_OFFSET);
  return bytes;
}

function decodePlaintext(bytes: Uint8Array): Result<Plaintext, OpenProblem> {
  const version = bytes[VERSION_OFFSET];
  if (version === undefined || version === INVALID_VERSION) {
    return fail("unreadable");
  }
  if (version > PLAINTEXT_VERSION) {
    return fail("newer-version");
  }
  if (version < PLAINTEXT_VERSION) {
    return fail("unreadable");
  }
  const kind = bytes[KIND_OFFSET];
  if (kind === KIND_NOTICE && bytes.length === NOTICE_BYTES) {
    const reason = SIGNER_NOTICE_REASONS[bytes[REASON_OFFSET] ?? SIGNER_NOTICE_REASONS.length];
    return reason === undefined ? fail("unreadable") : ok({ kind: "notice", reason });
  }
  if (kind !== KIND_PROOF || bytes.length < PROOF_OFFSET + MIN_PROOF_BYTES) {
    return fail("unreadable");
  }
  if (bytes[NAMESPACE_OFFSET] !== NAMESPACE_EIP155) {
    return fail("newer-version");
  }
  const chainId = new DataView(bytes.buffer, bytes.byteOffset).getBigUint64(CHAIN_ID_OFFSET);
  if (chainId > BigInt(Number.MAX_SAFE_INTEGER)) {
    return fail("unreadable");
  }
  return ok({
    kind: "proof",
    namespace: PROOF_NAMESPACE,
    chainId: Number(chainId),
    address: toChecksumAddress(bytes.slice(ADDRESS_OFFSET, PROOF_OFFSET)),
    proof: bytes.slice(PROOF_OFFSET),
  });
}

async function aesKey(raw: Uint8Array, usage: "encrypt" | "decrypt"): Promise<CryptoKey> {
  return crypto.subtle.importKey("raw", raw.slice(), AES_GCM, false, [usage]);
}

/**
 * Encrypts an answer to the requester's public key with a fresh one-time key of the signer.
 * Throws for an empty proof and when the sealed answer would be larger than `ANSWER_MAX_BYTES`.
 */
export async function sealAnswer(challenge: Challenge, plaintext: Plaintext): Promise<Uint8Array> {
  if (plaintext.kind === "proof" && plaintext.proof.length < MIN_PROOF_BYTES) {
    throw new Error("an answer needs a proof");
  }
  const sealed = await sealBytes(challenge, encodePlaintext(plaintext));
  if (sealed.length > ANSWER_MAX_BYTES) {
    throw new Error(`a sealed answer of ${sealed.length} bytes exceeds ${ANSWER_MAX_BYTES}`);
  }
  return sealed;
}

/** Encrypts already encoded plaintext bytes; `sealAnswer` is the way to seal an answer. */
export async function sealBytes(challenge: Challenge, encoded: Uint8Array): Promise<Uint8Array> {
  const ephemeralSecret = generateSecret();
  const ephemeralPublic = publicKeyOf(ephemeralSecret);
  const shared = x25519.getSharedSecret(ephemeralSecret, challenge.requesterKey);
  const key = answerKey(shared, challenge.requestId, ephemeralPublic, challenge.requesterKey);
  const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES));
  const ciphertext = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: AES_GCM, iv },
      await aesKey(key, "encrypt"),
      encoded.slice(),
    ),
  );
  const sealed = new Uint8Array(CIPHERTEXT_OFFSET + ciphertext.length);
  sealed.set(ephemeralPublic, EPHEMERAL_KEY_OFFSET);
  sealed.set(iv, IV_OFFSET);
  sealed.set(ciphertext, CIPHERTEXT_OFFSET);
  return sealed;
}

/** Decrypts and parses a sealed answer with the requester secret. */
export async function openAnswer(
  sealed: Uint8Array,
  challenge: Challenge,
  secret: Uint8Array,
): Promise<Result<Plaintext, OpenProblem>> {
  const ephemeralPublic = sealed.slice(EPHEMERAL_KEY_OFFSET, IV_OFFSET);
  const iv = sealed.slice(IV_OFFSET, CIPHERTEXT_OFFSET);
  const ciphertext = sealed.slice(CIPHERTEXT_OFFSET);
  if (ephemeralPublic.length < KEY_BYTES || iv.length < IV_BYTES || ciphertext.length === 0) {
    return fail("unreadable");
  }
  try {
    const shared = x25519.getSharedSecret(secret, ephemeralPublic);
    const key = answerKey(shared, challenge.requestId, ephemeralPublic, challenge.requesterKey);
    const opened = await crypto.subtle.decrypt(
      { name: AES_GCM, iv },
      await aesKey(key, "decrypt"),
      ciphertext,
    );
    return decodePlaintext(new Uint8Array(opened));
  } catch {
    return fail("unreadable");
  }
}
