import { toHex } from "./hex";
import { ANSWER_MAX_BYTES } from "./policy";
import { fail, ok, type Result } from "./result";
import { INVALID_VERSION, REQUEST_ID_BYTES } from "./wire";

/** The file a signer sends back when the relay cannot carry the answer. */
export const ANSWER_FILE_EXTENSION = ".wpa";

const FILE_NAME_PREFIX = "wallet-proof-answer-";
const NAMED_ID_HEX_CHARS = 8;
const FORMAT = 1;
const FORMAT_OFFSET = 0;
const REQUEST_ID_OFFSET = FORMAT_OFFSET + 1;
const ENVELOPE_OFFSET = REQUEST_ID_OFFSET + REQUEST_ID_BYTES;

/** The largest answer file a page needs to read: the header and an envelope at the answer cap. */
export const ANSWER_FILE_MAX_BYTES = ENVELOPE_OFFSET + ANSWER_MAX_BYTES;

export type AnswerFileProblem = "damaged" | "newer-version" | "other-request";

export function answerFileName(requestId: Uint8Array): string {
  return `${FILE_NAME_PREFIX}${toHex(requestId).slice(0, NAMED_ID_HEX_CHARS)}${ANSWER_FILE_EXTENSION}`;
}

/**
 * A format byte, the request id the answer belongs to, then the sealed envelope.
 * Throws a `RangeError` when `requestId` is not `REQUEST_ID_BYTES` long.
 */
export function encodeAnswerFile(
  requestId: Uint8Array,
  envelope: Uint8Array,
): Uint8Array<ArrayBuffer> {
  if (requestId.length !== REQUEST_ID_BYTES) {
    throw new RangeError(`a request id is ${REQUEST_ID_BYTES} bytes, not ${requestId.length}`);
  }
  const file = new Uint8Array(ENVELOPE_OFFSET + envelope.length);
  file[FORMAT_OFFSET] = FORMAT;
  file.set(requestId, REQUEST_ID_OFFSET);
  file.set(envelope, ENVELOPE_OFFSET);
  return file;
}

/** The sealed envelope of an answer file made for the request with id `requestId`. */
export function decodeAnswerFile(
  bytes: Uint8Array,
  requestId: Uint8Array,
): Result<Uint8Array, AnswerFileProblem> {
  const format = bytes[FORMAT_OFFSET];
  if (format === undefined || format === INVALID_VERSION) {
    return fail("damaged");
  }
  if (format > FORMAT) {
    return fail("newer-version");
  }
  if (bytes.length <= ENVELOPE_OFFSET || bytes.length > ANSWER_FILE_MAX_BYTES) {
    return fail("damaged");
  }
  const envelope = bytes.slice(ENVELOPE_OFFSET);
  const named = bytes.slice(REQUEST_ID_OFFSET, ENVELOPE_OFFSET);
  return toHex(named) === toHex(requestId) ? ok(envelope) : fail("other-request");
}
