export const HEX_PREFIX = "0x";
export const BYTE_HEX_DIGITS = 2;
export const HEX_RADIX = 16;

export const HEX_DIGIT_CLASS = "0-9a-fA-F";
const HEX_PAIR = new RegExp(`^[${HEX_DIGIT_CLASS}]{${BYTE_HEX_DIGITS}}$`);

/** Matches text made only of hex digits, including the empty text. */
export const HEX_DIGITS_ONLY = new RegExp(`^[${HEX_DIGIT_CLASS}]*$`);

/** Lowercase hex of `bytes`, without a prefix. */
export function toHex(bytes: Uint8Array): string {
  let text = "";
  for (const byte of bytes) {
    text += byte.toString(HEX_RADIX).padStart(BYTE_HEX_DIGITS, "0");
  }
  return text;
}

/** Lowercase hex of `bytes` with the `0x` prefix wallets expect. */
export function toPrefixedHex(bytes: Uint8Array): string {
  return `${HEX_PREFIX}${toHex(bytes)}`;
}

/** Bytes of an even-length hex string with an optional `0x` prefix; `null` when it is not hex. */
export function fromHex(text: string): Uint8Array | null {
  const digits = text.startsWith(HEX_PREFIX) ? text.slice(HEX_PREFIX.length) : text;
  if (digits.length % BYTE_HEX_DIGITS !== 0) {
    return null;
  }
  const bytes = new Uint8Array(digits.length / BYTE_HEX_DIGITS);
  for (let index = 0; index < bytes.length; index += 1) {
    const pair = digits.slice(index * BYTE_HEX_DIGITS, (index + 1) * BYTE_HEX_DIGITS);
    if (!HEX_PAIR.test(pair)) {
      return null;
    }
    bytes[index] = Number.parseInt(pair, HEX_RADIX);
  }
  return bytes;
}
