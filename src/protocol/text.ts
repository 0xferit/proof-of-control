import { HEX_DIGIT_CLASS, HEX_PREFIX } from "./hex";
import { NAME_MAX_CHARS, REASON_MAX_CHARS } from "./policy";
import { fail, ok, type Result } from "./result";

export type TextField = "name" | "reason";

export type TextProblem = {
  kind:
    | "empty"
    | "too-long"
    | "other-script"
    | "web-address"
    | "looks-like-address"
    | "disallowed"
    | "no-letter";
  suggestion?: string;
};

const LIMITS: Record<TextField, number> = { name: NAME_MAX_CHARS, reason: REASON_MAX_CHARS };
const NAME_CHARACTERS = "A-Za-z0-9 '.,\\-&!?$";
const REASON_EXTRA_CHARACTERS = "():";
const ALLOWED: Record<TextField, RegExp> = {
  name: new RegExp(`^[${NAME_CHARACTERS}]*$`),
  reason: new RegExp(`^[${NAME_CHARACTERS}${REASON_EXTRA_CHARACTERS}]*$`),
};
const COMBINING_MARKS = /\p{M}/gu;
const WHITESPACE_RUN = /\s+/g;
const NOT_PRINTABLE_ASCII = /[^\u0020-\u007E]/gu;
const UNICODE_LETTER = /\p{L}/u;
const WEB_ADDRESS =
  /(?:[a-z][a-z0-9+.-]*:\/\/|www\.|[a-z0-9-]+\.(?:com|org|net|io|xyz|eth|app|dev|co|me|info|biz|finance|exchange|crypto|wallet|tech)\b)/i;
const NON_ALPHANUMERIC = /[^A-Za-z0-9]/g;
const PREFIXED_HEX_MIN_DIGITS = 4;
const LONG_HEX_RUN_MIN_DIGITS = 16;
const LONG_HEX_RUN_MIN_DECIMALS = 4;
const HEX_PREFIX_RUN = new RegExp(
  `${HEX_PREFIX}[${HEX_DIGIT_CLASS}]{${PREFIXED_HEX_MIN_DIGITS}}`,
  "i",
);
const HEX_RUN = new RegExp(`[${HEX_DIGIT_CLASS}]{${LONG_HEX_RUN_MIN_DIGITS},}`, "g");
const DIGIT = /[0-9]/g;
const LETTER = /[A-Za-z]/;
const LATIN_EXAMPLE = "Example: Zhenya.";

const REPLACEMENTS: Record<string, string> = {
  "‘": "'",
  "’": "'",
  "–": "-",
  "—": "-",
  ß: "ss",
  ø: "o",
  æ: "ae",
  œ: "oe",
  ł: "l",
  đ: "d",
  ð: "d",
  þ: "th",
  ı: "i",
  "€": "EUR",
  "£": "GBP",
  "%": " percent",
};

const escapeRegExp = (text: string): string => text.replace(/[\\^$.*+?()[\]{}|-]/g, "\\$&");
const NEEDS_REPLACING = new RegExp(
  [NOT_PRINTABLE_ASCII.source, ...Object.keys(REPLACEMENTS).map(escapeRegExp)].join("|"),
  "gu",
);

function normalise(raw: string): string {
  const folded = raw
    .normalize("NFKD")
    .replace(COMBINING_MARKS, "")
    .replace(NEEDS_REPLACING, (character) => REPLACEMENTS[character] ?? character);
  return folded.replace(WHITESPACE_RUN, " ").trim();
}

function looksLikeAddress(text: string): boolean {
  const stripped = text.replace(NON_ALPHANUMERIC, "");
  if (HEX_PREFIX_RUN.test(stripped)) {
    return true;
  }
  return (stripped.match(HEX_RUN) ?? []).some(
    (run) => (run.match(DIGIT) ?? []).length >= LONG_HEX_RUN_MIN_DECIMALS,
  );
}

/**
 * Cleans a requester name or reason into the plain text a wallet shows. The cleaned form is a
 * fixed point: `cleanText(field, value)` returns `value` unchanged, which decoders rely on.
 */
export function cleanText(field: TextField, raw: string): Result<string, TextProblem> {
  const text = normalise(raw);
  const leftover = text.match(NOT_PRINTABLE_ASCII)?.join("") ?? "";
  if (leftover !== "") {
    return UNICODE_LETTER.test(leftover)
      ? fail({ kind: "other-script", suggestion: LATIN_EXAMPLE })
      : fail({ kind: "disallowed" });
  }
  if (text === "") {
    return fail({ kind: "empty" });
  }
  if (WEB_ADDRESS.test(text)) {
    return fail({ kind: "web-address" });
  }
  if (!ALLOWED[field].test(text)) {
    return fail({ kind: "disallowed" });
  }
  if (text.length > LIMITS[field]) {
    return fail({ kind: "too-long" });
  }
  if (!LETTER.test(text)) {
    return fail({ kind: "no-letter" });
  }
  if (looksLikeAddress(text)) {
    return fail({ kind: "looks-like-address" });
  }
  return ok(text);
}
