/** Grace for clock skew: applied after expiry and when refusing a `createdAt` in the future. */
export const CLOCK_TOLERANCE_SECONDS = 300;

/** Shared leading or trailing hex characters at which a different wallet counts as a look-alike. */
export const LOOKALIKE_MATCH_CHARS = 3;

export const NAME_MAX_CHARS = 40;

export const REASON_MAX_CHARS = 100;

export const CODE_MAX_CHARS = 600;

export const MILLISECONDS_PER_SECOND = 1000;
export const SECONDS_PER_HOUR = 3600;
const HOURS_PER_DAY = 24;
export const SECONDS_PER_DAY = HOURS_PER_DAY * SECONDS_PER_HOUR;
const DAYS_PER_WEEK = 7;
const RELAY_RETENTION_DAYS = 8;

/** Request lifetime for each lifetime code; the keys are the only valid codes. */
export const LIFETIME_SECONDS = {
  1: SECONDS_PER_HOUR,
  2: SECONDS_PER_DAY,
  3: DAYS_PER_WEEK * SECONDS_PER_DAY,
} as const;

export const RELAY_RETENTION_SECONDS = RELAY_RETENTION_DAYS * SECONDS_PER_DAY;

export const MAILBOX_MAX_ANSWERS = 20;

/** The only chain family a proof can name; it is the namespace of CAIP-2 chain ids. */
export const PROOF_NAMESPACE = "eip155";

export const BYTES_PER_KIB = 1024;
const ANSWER_MAX_KIB = 512;
/** The largest sealed answer, sized for a zero-knowledge proof answer of about 292 KiB. */
export const ANSWER_MAX_BYTES = ANSWER_MAX_KIB * BYTES_PER_KIB;

const SECONDS_PER_MINUTE = 60;
const FIRST_SLOWDOWN_MINUTES = 5;
const SECOND_SLOWDOWN_MINUTES = 30;

/** Length of the window in which the relay counts a rate key's requests. */
export const RATE_WINDOW_SECONDS = SECONDS_PER_MINUTE;

/** Relay writes allowed per minute for one rate key: an IPv4 address or an IPv6 /64. */
export const WRITES_PER_MINUTE = 10;

/** Relay reads allowed per minute for one rate key. */
export const READS_PER_MINUTE = 120;

/** How often a waiting page checks its mailbox, by how long the page has been waiting. */
export const POLL_SCHEDULE = [
  { afterSeconds: 0, everySeconds: 5 },
  { afterSeconds: FIRST_SLOWDOWN_MINUTES * SECONDS_PER_MINUTE, everySeconds: 15 },
  { afterSeconds: SECOND_SLOWDOWN_MINUTES * SECONDS_PER_MINUTE, everySeconds: 60 },
] as const;

/** Pauses before each try of sending an answer to the relay; one entry per try. */
export const RELAY_RETRY_DELAYS_MS = [0, 400, 1200] as const;

const MAX_BUNDLE_GZIP_KIB = 160;
export const MAX_BUNDLE_GZIP_BYTES = MAX_BUNDLE_GZIP_KIB * BYTES_PER_KIB;

/** Reasons a signer can send in a notice; the index is the wire code in the sealed plaintext. */
export const SIGNER_NOTICE_REASONS = [
  "smart-wallet",
  "cannot-connect",
  "wrong-account",
  "other",
] as const;
