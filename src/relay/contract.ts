import { ANSWER_MAX_BYTES } from "../protocol/policy";

export const API_ROOT = "/api";

const API_PREFIX = `${API_ROOT}/v1`;
const BASE58_AND_JSON_HEADROOM = 2;

/** Most bytes a mailbox `POST` body may have: twice the answer cap, for base58 and the JSON wrapper. */
export const POST_BODY_MAX_BYTES = BASE58_AND_JSON_HEADROOM * ANSWER_MAX_BYTES;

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

export const NOW_PATH = `${API_PREFIX}/now`;

export const READ_TOKEN_HEADER = "X-Read-Token";

/** Relay path of one request's mailbox, keyed by the 32 hex characters of its `requestId`. */
export function mailboxPath(requestIdHex: string): string {
  return `${API_PREFIX}/mailbox/${requestIdHex}`;
}

/** Body of a mailbox `POST`: the sealed answer in base58. */
export type PostAnswerRequest = { sealed: string };

/** Body of a 201 reply to a mailbox `POST`; `receivedAt` is in Unix seconds. */
export type PostAnswerResponse = { receivedAt: number };

/** Body of `GET` on the clock path: the relay's clock in Unix seconds. */
export type GetNowResponse = { now: number };

/** Body of a mailbox `GET`: base58 `sealed` answers, arrival times and the relay clock. */
export type GetAnswersResponse = GetNowResponse & {
  answers: (PostAnswerRequest & PostAnswerResponse)[];
};
