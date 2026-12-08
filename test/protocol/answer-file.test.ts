import { describe, expect, it } from "vitest";
import {
  ANSWER_FILE_EXTENSION,
  ANSWER_FILE_MAX_BYTES,
  answerFileName,
  decodeAnswerFile,
  encodeAnswerFile,
} from "../../src/protocol/answer-file";
import { REQUEST_ID_BYTES } from "../../src/protocol/wire";

const REQUEST_ID = new Uint8Array(REQUEST_ID_BYTES).map((_, index) => index + 1);
const ENVELOPE = new Uint8Array([9, 8, 7, 6]);
const FORMAT_OFFSET = 0;
const REQUEST_ID_OFFSET = 1;
const UNKNOWN_FORMAT = 0;
const NEWER_FORMAT = 2;

function withByte(bytes: Uint8Array, offset: number, value: number): Uint8Array {
  const changed = bytes.slice();
  changed[offset] = value;
  return changed;
}

describe("answer files", () => {
  const file = encodeAnswerFile(REQUEST_ID, ENVELOPE);

  it("round-trips the envelope for its own request", () => {
    expect(decodeAnswerFile(file, REQUEST_ID)).toEqual({ ok: true, value: ENVELOPE });
  });

  it("names the file after the first 8 hex characters of the request id", () => {
    expect(answerFileName(REQUEST_ID)).toBe(`wallet-proof-answer-01020304${ANSWER_FILE_EXTENSION}`);
  });

  it("refuses a file whose request id differs in one byte as another request's", () => {
    const changed = withByte(file, REQUEST_ID_OFFSET, (file[REQUEST_ID_OFFSET] ?? 0) ^ 1);
    expect(decodeAnswerFile(changed, REQUEST_ID)).toEqual({ ok: false, problem: "other-request" });
  });

  it("reads format byte 0 and an empty file as damaged", () => {
    expect(decodeAnswerFile(withByte(file, FORMAT_OFFSET, UNKNOWN_FORMAT), REQUEST_ID)).toEqual({
      ok: false,
      problem: "damaged",
    });
    expect(decodeAnswerFile(new Uint8Array(), REQUEST_ID)).toEqual({
      ok: false,
      problem: "damaged",
    });
  });

  it("reads format byte 2 as newer-version", () => {
    expect(decodeAnswerFile(withByte(file, FORMAT_OFFSET, NEWER_FORMAT), REQUEST_ID)).toEqual({
      ok: false,
      problem: "newer-version",
    });
  });

  it("refuses to encode a request id that is not REQUEST_ID_BYTES long", () => {
    expect(() => encodeAnswerFile(REQUEST_ID.subarray(1), ENVELOPE)).toThrow(RangeError);
    expect(() => encodeAnswerFile(new Uint8Array(REQUEST_ID_BYTES + 1), ENVELOPE)).toThrow(
      RangeError,
    );
  });

  it("reads a file one byte over ANSWER_FILE_MAX_BYTES as damaged", () => {
    const envelopeAtCap = new Uint8Array(ANSWER_FILE_MAX_BYTES - file.length + ENVELOPE.length);
    const atCap = encodeAnswerFile(REQUEST_ID, envelopeAtCap);
    expect(atCap).toHaveLength(ANSWER_FILE_MAX_BYTES);
    expect(decodeAnswerFile(atCap, REQUEST_ID).ok).toBe(true);
    const over = encodeAnswerFile(REQUEST_ID, new Uint8Array(envelopeAtCap.length + 1));
    expect(decodeAnswerFile(over, REQUEST_ID)).toEqual({ ok: false, problem: "damaged" });
  });

  it("reads a file with a header but no envelope as damaged", () => {
    expect(
      decodeAnswerFile(file.slice(0, REQUEST_ID_OFFSET + REQUEST_ID_BYTES), REQUEST_ID),
    ).toEqual({
      ok: false,
      problem: "damaged",
    });
  });
});
