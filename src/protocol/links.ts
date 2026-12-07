import { BASE58_ALPHABET, decodeBase58, encodeBase58 } from "./base58";
import { keccak256, toChecksumAddress } from "./evm";
import { fromHex, toHex } from "./hex";
import { ANSWER_MAX_BYTES, CODE_MAX_CHARS, LIFETIME_SECONDS } from "./policy";
import { fail, ok, type Result } from "./result";
import { publicKeyOf, requestIdOfSecret } from "./seal";
import { cleanText, type TextField } from "./text";
import type { Address, Challenge, LifetimeCode, Link } from "./types";
import { ADDRESS_BYTES, INVALID_VERSION, KEY_BYTES, REQUEST_ID_BYTES } from "./wire";

const LINK_VERSION = 1;
const TYPE_NONE = 0;

const VERSION_OFFSET = 0;
const TYPE_OFFSET = 1;
const HEADER_BYTES = TYPE_OFFSET + 1;

/** Width of the keccak checksum that ends every link code. */
export const CHECKSUM_BYTES = 4;
const WALLET_ABSENT = 0;
const WALLET_PRESENT = 1;
const SECONDS_FIELD_BYTES = Uint32Array.BYTES_PER_ELEMENT;
const MIN_CODE_CHARS = 20;
const MAX_WRAPPED_PARTS = 8;
const LEADING_CODE = new RegExp(`^[${BASE58_ALPHABET}]+`);
const WHITESPACE = /\s+/;
/** Separates a route path from the code a link carries. */
export const FRAGMENT_MARKER = "#";

const textEncoder = new TextEncoder();
const strictDecoder = new TextDecoder("utf-8", { fatal: true });

export type LinkProblem = "damaged" | "newer-version" | "too-long";

function concat(...parts: Uint8Array[]): Uint8Array {
  const joined = new Uint8Array(parts.reduce((total, part) => total + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    joined.set(part, offset);
    offset += part.length;
  }
  return joined;
}

function text8(value: string): Uint8Array {
  const bytes = textEncoder.encode(value);
  return concat(Uint8Array.of(bytes.length), bytes);
}

type Reader = {
  take(length: number): Uint8Array;
  byte(): number;
  text8(field: TextField): string;
  rest(): Uint8Array;
  atEnd(): boolean;
};

function readerOf(bytes: Uint8Array): Reader {
  let offset = 0;
  const reader: Reader = {
    take(length) {
      if (offset + length > bytes.length) {
        throw new RangeError("link ended early");
      }
      const part = bytes.slice(offset, offset + length);
      offset += length;
      return part;
    },
    byte: () => reader.take(1)[0] ?? 0,
    text8(field) {
      const value = strictDecoder.decode(reader.take(reader.byte()));
      const cleaned = cleanText(field, value);
      if (!cleaned.ok || cleaned.value !== value) {
        throw new RangeError("text is not in cleaned form");
      }
      return value;
    },
    rest: () => reader.take(bytes.length - offset),
    atEnd: () => offset === bytes.length,
  };
  return reader;
}

type FieldCodec<Value> = { write(value: Value): Uint8Array; read(reader: Reader): Value };

const secondsField: FieldCodec<number> = {
  write(value) {
    const bytes = new Uint8Array(SECONDS_FIELD_BYTES);
    new DataView(bytes.buffer).setUint32(0, value);
    return bytes;
  },
  read: (reader) => new DataView(reader.take(SECONDS_FIELD_BYTES).buffer).getUint32(0),
};

const lifetimeField: FieldCodec<LifetimeCode> = {
  write: (value) => Uint8Array.of(value),
  read(reader) {
    const code = reader.byte();
    if (!(code in LIFETIME_SECONDS)) {
      throw new RangeError("unknown lifetime");
    }
    return code as LifetimeCode;
  },
};

const fixedField = (length: number): FieldCodec<Uint8Array> => ({
  write: (value) => value,
  read: (reader) => reader.take(length),
});

const walletField: FieldCodec<Address | null> = {
  write: (value) =>
    value === null
      ? Uint8Array.of(WALLET_ABSENT)
      : concat(Uint8Array.of(WALLET_PRESENT), fromHex(value) ?? new Uint8Array()),
  read(reader) {
    const tag = reader.byte();
    if (tag !== WALLET_ABSENT && tag !== WALLET_PRESENT) {
      throw new RangeError("bad wallet tag");
    }
    return tag === WALLET_PRESENT ? toChecksumAddress(reader.take(ADDRESS_BYTES)) : null;
  },
};

const textField = (field: TextField): FieldCodec<string> => ({
  write: text8,
  read: (reader) => reader.text8(field),
});

type FieldTable<Value> = { [Key in keyof Value]: FieldCodec<Value[Key]> };

/** A codec for a record whose fields are written and read in the order the table declares. */
function tableCodec<Value extends object>(table: FieldTable<Value>): FieldCodec<Value> {
  const keys = Object.keys(table) as (keyof Value)[];
  return {
    write: (value) =>
      concat(...keys.map((key) => (table[key] as FieldCodec<unknown>).write(value[key]))),
    read(reader) {
      const value: Partial<Value> = {};
      for (const key of keys) {
        value[key] = (table[key] as FieldCodec<Value[keyof Value]>).read(reader);
      }
      return value as Value;
    },
  };
}

const challengeCodec = tableCodec<Challenge>({
  createdAt: secondsField,
  lifetime: lifetimeField,
  requesterKey: fixedField(KEY_BYTES),
  requestId: fixedField(REQUEST_ID_BYTES),
  expected: walletField,
  name: textField("name"),
  reason: textField("reason"),
});

const envelopeField: FieldCodec<Uint8Array> = {
  write: (value) => value,
  read(reader) {
    const envelope = reader.rest();
    if (envelope.length === 0 || envelope.length > ANSWER_MAX_BYTES) {
      throw new RangeError("answer size");
    }
    return envelope;
  },
};

type LinkBody<Kind extends Link["type"]> = Omit<Extract<Link, { type: Kind }>, "type">;

type LinkCodecs = {
  [Kind in Link["type"]]: { tag: number; body: FieldCodec<LinkBody<Kind>> };
};

const LINK_CODECS = {
  challenge: { tag: 1, body: tableCodec<LinkBody<"challenge">>({ challenge: challengeCodec }) },
  private: {
    tag: 2,
    body: tableCodec<LinkBody<"private">>({
      challenge: challengeCodec,
      secret: fixedField(KEY_BYTES),
    }),
  },
  answer: {
    tag: 3,
    body: tableCodec<LinkBody<"answer">>({
      requestId: fixedField(REQUEST_ID_BYTES),
      envelope: envelopeField,
    }),
  },
} satisfies LinkCodecs;

type LinkKind = keyof typeof LINK_CODECS;

function checksumOf(unsigned: Uint8Array): Uint8Array {
  return keccak256(unsigned).slice(0, CHECKSUM_BYTES);
}

/** Serialises a link into its base58 code, with a version byte and a keccak checksum. */
export function encodeLink(link: Link): string {
  const { tag, body } = LINK_CODECS[link.type];
  const header = new Uint8Array(HEADER_BYTES);
  header[VERSION_OFFSET] = LINK_VERSION;
  header[TYPE_OFFSET] = tag;
  const unsigned = concat(header, (body as FieldCodec<unknown>).write(link));
  return encodeBase58(concat(unsigned, checksumOf(unsigned)));
}

function readLink(tag: number, reader: Reader): Link {
  const kind = (Object.keys(LINK_CODECS) as LinkKind[]).find(
    (name) => LINK_CODECS[name].tag === tag,
  );
  if (kind === undefined) {
    throw new RangeError("unknown link type");
  }
  const link = {
    type: kind,
    ...(LINK_CODECS[kind].body as FieldCodec<object>).read(reader),
  } as Link;
  if (
    link.type === "private" &&
    (toHex(publicKeyOf(link.secret)) !== toHex(link.challenge.requesterKey) ||
      toHex(requestIdOfSecret(link.secret)) !== toHex(link.challenge.requestId))
  ) {
    throw new RangeError("private link does not match its secret");
  }
  return link;
}

/** Reads a base58 code back into a link, or says why it cannot be used. */
export function decodeLink(code: string): Result<Link, LinkProblem> {
  if (code.length > CODE_MAX_CHARS) {
    return fail("too-long");
  }
  const bytes = decodeBase58(code);
  if (bytes === null || bytes.length < HEADER_BYTES + CHECKSUM_BYTES) {
    return fail("damaged");
  }
  const unsigned = bytes.slice(0, bytes.length - CHECKSUM_BYTES);
  const expected = checksumOf(unsigned);
  if (toHex(expected) !== toHex(bytes.slice(bytes.length - CHECKSUM_BYTES))) {
    return fail("damaged");
  }
  const version = unsigned[VERSION_OFFSET] ?? INVALID_VERSION;
  if (version > LINK_VERSION) {
    return fail("newer-version");
  }
  if (version === INVALID_VERSION) {
    return fail("damaged");
  }
  try {
    const reader = readerOf(unsigned.slice(HEADER_BYTES));
    const link = readLink(unsigned[TYPE_OFFSET] ?? TYPE_NONE, reader);
    return reader.atEnd() ? ok(link) : fail("damaged");
  } catch {
    return fail("damaged");
  }
}

function codeCandidates(pasted: string): string[] {
  const start = pasted.indexOf(FRAGMENT_MARKER);
  const parts = pasted
    .slice(start + FRAGMENT_MARKER.length)
    .trim()
    .split(WHITESPACE);
  const candidates: string[] = [];
  let joined = "";
  for (const part of parts.slice(0, MAX_WRAPPED_PARTS)) {
    const run = LEADING_CODE.exec(part)?.[0] ?? "";
    joined += run;
    if (joined.length >= MIN_CODE_CHARS) {
      candidates.push(joined);
    }
    if (run.length < part.length) {
      break;
    }
  }
  return candidates;
}

/**
 * Finds a link code in text a person pasted: a full link, a bare code, or a message that
 * contains a link. Chat apps and mail clients wrap long lines, so a code split across a few
 * whitespace-separated parts is joined back. The first candidate that is not damaged wins (a
 * code that decodes, or one `decodeLink` rejects as too long or from a newer version); with
 * none, the first candidate is returned so `decodeLink` reports it as damaged.
 */
export function extractCode(pasted: string): string | null {
  const candidates = codeCandidates(pasted);
  const decodable = candidates.find((candidate) => {
    const decoded = decodeLink(candidate);
    return decoded.ok || decoded.problem !== "damaged";
  });
  return decodable ?? candidates[0] ?? null;
}
