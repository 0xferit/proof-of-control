export const BASE58_ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
const BASE = BASE58_ALPHABET.length;
const BYTE_BASE = 256;
const ZERO_DIGIT = BASE58_ALPHABET.charAt(0);

const DIGIT_OF = new Map(
  [...BASE58_ALPHABET].map((character, index) => [character, index] as const),
);

/** Bitcoin-alphabet base58 of `bytes`; each leading zero byte becomes a leading `1`. */
export function encodeBase58(bytes: Uint8Array): string {
  const digits: number[] = [];
  for (const byte of bytes) {
    let carry = byte;
    for (let index = 0; index < digits.length; index += 1) {
      const value = (digits[index] ?? 0) * BYTE_BASE + carry;
      digits[index] = value % BASE;
      carry = Math.floor(value / BASE);
    }
    while (carry > 0) {
      digits.push(carry % BASE);
      carry = Math.floor(carry / BASE);
    }
  }
  let leadingZeros = 0;
  while (leadingZeros < bytes.length && bytes[leadingZeros] === 0) {
    leadingZeros += 1;
  }
  return (
    ZERO_DIGIT.repeat(leadingZeros) +
    digits
      .reverse()
      .map((digit) => BASE58_ALPHABET.charAt(digit))
      .join("")
  );
}

/** Inverse of `encodeBase58`; `null` for any character outside the alphabet. */
export function decodeBase58(text: string): Uint8Array | null {
  const bytes: number[] = [];
  for (const character of text) {
    const digit = DIGIT_OF.get(character);
    if (digit === undefined) {
      return null;
    }
    let carry = digit;
    for (let index = 0; index < bytes.length; index += 1) {
      const value = (bytes[index] ?? 0) * BASE + carry;
      bytes[index] = value % BYTE_BASE;
      carry = Math.floor(value / BYTE_BASE);
    }
    while (carry > 0) {
      bytes.push(carry % BYTE_BASE);
      carry = Math.floor(carry / BYTE_BASE);
    }
  }
  let leadingOnes = 0;
  while (leadingOnes < text.length && text.charAt(leadingOnes) === ZERO_DIGIT) {
    leadingOnes += 1;
  }
  return Uint8Array.from([...new Array<number>(leadingOnes).fill(0), ...bytes.reverse()]);
}
