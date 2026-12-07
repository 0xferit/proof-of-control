import { BYTE_HEX_DIGITS } from "./hex";

export const ADDRESS_BYTES = 20;
export const SIGNATURE_BYTES = 65;
export const KEY_BYTES = 32;
export const REQUEST_ID_BYTES = 16;

/** Version byte 0 is never written by any format, so a zero marks damaged input. */
export const INVALID_VERSION = 0;

export const ADDRESS_HEX_CHARS = ADDRESS_BYTES * BYTE_HEX_DIGITS;
export const REQUEST_ID_HEX_CHARS = REQUEST_ID_BYTES * BYTE_HEX_DIGITS;
