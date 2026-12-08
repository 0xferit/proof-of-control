import { HEX_DIGIT_CLASS } from "../protocol/hex";
import { RATE_WINDOW_SECONDS, RELAY_RETENTION_SECONDS } from "../protocol/policy";

const UNKNOWN_ADDRESS_KEY = "unknown";
const IPV4_OCTET = "(?:25[0-5]|2[0-4]\\d|1\\d\\d|[1-9]?\\d)";
const IPV4_OCTETS = 4;
const IPV4_TEXT = `${IPV4_OCTET}(?:\\.${IPV4_OCTET}){${IPV4_OCTETS - 1}}`;
const IPV4 = new RegExp(`^${IPV4_TEXT}$`);
const IPV4_MAPPED = new RegExp(`^::ffff:(${IPV4_TEXT})$`, "i");
const IPV6_GROUP_WIDTH = 4;
const IPV6_GROUP = new RegExp(`^[${HEX_DIGIT_CLASS}]{1,${IPV6_GROUP_WIDTH}}$`);
const IPV6_GROUPS = 8;
const IPV6_PREFIX_GROUPS = 4;
const PARTS_AROUND_ELISION = 2;
const GROUP_SEPARATOR = ":";
const ELISION = "::";

/** One rate key's requests inside the current window. */
export type RateState = { windowStart: number; used: number };

/**
 * Whether the request's `Origin` header names this site. It keeps other websites from writing
 * through a visitor's browser; a client that is not a browser can send any `Origin`.
 */
export function isFromSameOrigin(request: Request): boolean {
  return request.headers.get("Origin") === new URL(request.url).origin;
}

function expandIpv6(address: string): string[] | null {
  const halves = address.split(ELISION);
  if (halves.length > PARTS_AROUND_ELISION) {
    return null;
  }
  const split = (half: string | undefined): string[] =>
    half === undefined || half === "" ? [] : half.split(GROUP_SEPARATOR);
  const head = split(halves[0]);
  const tail = split(halves[1]);
  const missing = IPV6_GROUPS - head.length - tail.length;
  const elided = halves.length === PARTS_AROUND_ELISION;
  if (elided ? missing < 1 : missing !== 0) {
    return null;
  }
  const groups = [...head, ...new Array<string>(elided ? missing : 0).fill("0"), ...tail];
  return groups.every((group) => IPV6_GROUP.test(group))
    ? groups.map((group) => group.toLowerCase().padStart(IPV6_GROUP_WIDTH, "0"))
    : null;
}

/**
 * The bucket a client is limited in: an IPv4 address (also as IPv4-mapped IPv6 with a dotted tail) is its
 * own bucket, an IPv6 address in colon-hex form shares a bucket with its /64, and anything else
 * shares one unknown bucket.
 */
export function rateKey(address: string): string {
  const mapped = IPV4_MAPPED.exec(address)?.[1];
  if (mapped !== undefined) {
    return mapped;
  }
  if (IPV4.test(address)) {
    return address;
  }
  const groups = expandIpv6(address);
  return groups === null
    ? UNKNOWN_ADDRESS_KEY
    : groups.slice(0, IPV6_PREFIX_GROUPS).join(GROUP_SEPARATOR);
}

/** An empty window that starts at `now`. */
export function freshRateState(now: number): RateState {
  return { windowStart: now, used: 0 };
}

/** Counts one request against `limit` per window; a refused request is not counted. */
export function takeToken(
  state: RateState,
  limit: number,
  now: number,
): { allowed: boolean; state: RateState } {
  const current = now >= state.windowStart + RATE_WINDOW_SECONDS ? freshRateState(now) : state;
  return current.used >= limit
    ? { allowed: false, state: current }
    : { allowed: true, state: { ...current, used: current.used + 1 } };
}

/** Unix seconds at which an answer received at `receivedAt` is due for deletion. */
export function retentionDeadline(receivedAt: number): number {
  return receivedAt + RELAY_RETENTION_SECONDS;
}

/** Answers received at or before this time are due for deletion at `now`. */
export function retentionCutoff(now: number): number {
  return now - RELAY_RETENTION_SECONDS;
}

const STORAGE_FULL_CODE = "SQLITE_FULL";

/** Whether a storage error says the Durable Object's database has no room left. */
export function isStorageFull(error: unknown): boolean {
  return error instanceof Error && error.message.includes(STORAGE_FULL_CODE);
}
