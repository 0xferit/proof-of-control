import { BYTE_HEX_DIGITS } from "./hex";

export const ADDRESS_BYTES = 20;
export const SCALAR_BYTES = 32;
export const COMPACT_SIGNATURE_BYTES = 2 * SCALAR_BYTES;
const RECOVERY_ID_BYTES = 1;
export const SIGNATURE_BYTES = COMPACT_SIGNATURE_BYTES + RECOVERY_ID_BYTES;
export const KEY_BYTES = 32;
export const REQUEST_ID_BYTES = 16;
export const SHA256_BYTES = 32;

/** Version byte 0 is never written by any format, so a zero marks damaged input. */
export const INVALID_VERSION = 0;

export const ADDRESS_HEX_CHARS = ADDRESS_BYTES * BYTE_HEX_DIGITS;
export const REQUEST_ID_HEX_CHARS = REQUEST_ID_BYTES * BYTE_HEX_DIGITS;
