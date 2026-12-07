const API_PREFIX = "/api/v1";

export const NOW_PATH = `${API_PREFIX}/now`;

export const READ_TOKEN_HEADER = "X-Read-Token";

/** Relay path of one request's mailbox, keyed by the 32 hex characters of its `requestId`. */
export function mailboxPath(requestIdHex: string): string {
  return `${API_PREFIX}/mailbox/${requestIdHex}`;
}

/** Body of a 201 reply to a mailbox `POST`; `receivedAt` is in Unix seconds. */
export type PostAnswerResponse = { receivedAt: number };

/** Body of a mailbox `GET`: base58 `sealed` answers, arrival times and the relay clock. */
export type GetAnswersResponse = {
  answers: ({ sealed: string } & PostAnswerResponse)[];
  now: number;
};
