import { API_PREFIX } from "./paths";

export { API_ROOT, NOW_PATH } from "./paths";

/** The header Cloudflare sets with the connecting client's address; clients cannot choose it. */
export const CLIENT_ADDRESS_HEADER = "CF-Connecting-IP";

/** The first status that means the relay itself failed, so the same request may succeed later. */
export const SERVER_ERROR_MIN_STATUS = 500;

export const RELAY_STATUS = {
  ok: 200,
  created: 201,
  badRequest: 400,
  forbidden: 403,
  notFound: 404,
  methodNotAllowed: 405,
  conflict: 409,
  tooLarge: 413,
  tooManyRequests: 429,
} as const;

export const READ_TOKEN_HEADER = "X-Read-Token";

const MAILBOX_ROOT = `${API_PREFIX}/mailbox/`;
const SEGMENT_SEPARATOR = "/";

/** Relay path of one request's mailbox, keyed by the 32 hex characters of its `requestId`. */
export function mailboxPath(requestIdHex: string): string {
  return `${MAILBOX_ROOT}${requestIdHex}`;
}

/** Relay path of one sealed reply, keyed by the lowercase hex SHA-256 of its bytes. */
export function replyPath(requestIdHex: string, digestHex: string): string {
  return `${mailboxPath(requestIdHex)}${SEGMENT_SEPARATOR}${digestHex}`;
}

/** The segments of a mailbox or reply path, unchecked; null for any other path. */
export function parseRelayPath(
  pathname: string,
): { requestIdHex: string; digestHex: string | undefined } | null {
  if (!pathname.startsWith(MAILBOX_ROOT)) {
    return null;
  }
  const [requestIdHex = "", digestHex, ...rest] = pathname
    .slice(MAILBOX_ROOT.length)
    .split(SEGMENT_SEPARATOR);
  return rest.length > 0 ? null : { requestIdHex, digestHex };
}

/** Body of a 201 response to a mailbox `POST`; `receivedAt` is in Unix seconds. */
export type PostReplyResponse = { receivedAt: number };

/** Body of `GET` on the clock path: the relay's clock in Unix seconds. */
export type GetNowResponse = { now: number };

/** One reply in a mailbox listing; `size` is its length in bytes. */
export type ListedReply = { digest: string; size: number } & PostReplyResponse;

/**
 * Body of a mailbox `GET`: the replies' digests, sizes and arrival times, and the relay clock.
 * The key is `answers` on the wire, which waiting pages that are already open read.
 */
export type GetRepliesResponse = GetNowResponse & { answers: ListedReply[] };
