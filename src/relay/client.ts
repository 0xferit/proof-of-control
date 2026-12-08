import { OCTET_STREAM_MEDIA_TYPE } from "../media-types";
import { toHex } from "../protocol/hex";
import { MILLISECONDS_PER_SECOND, POLL_SCHEDULE, RELAY_RETRY_DELAYS_MS } from "../protocol/policy";
import { fail, ok, type Result } from "../protocol/result";
import {
  type GetNowResponse,
  type GetRepliesResponse,
  type ListedReply,
  mailboxPath,
  NOW_PATH,
  type PostReplyResponse,
  READ_TOKEN_HEADER,
  replyPath,
  SERVER_ERROR_MIN_STATUS,
} from "./contract";

/** `unreachable`: no usable response after the tries; `refused`: a response the client cannot use, such as a client error, a host with no relay or a malformed success. */
export type RelayProblem = "unreachable" | "refused";

/** A sealed reply in a mailbox; `key` is the digest the relay listed it under. */
export type RelayReply = { key: string; sealed: Uint8Array } & PostReplyResponse;

const SINGLE_TRY = [0] as const;

function pause(milliseconds: number): Promise<void> {
  return milliseconds === 0
    ? Promise.resolve()
    : new Promise((resolve) => setTimeout(resolve, milliseconds));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

const readJson = (response: Response): Promise<unknown> => response.json();
const readBytes = async (response: Response): Promise<Uint8Array> =>
  new Uint8Array(await response.arrayBuffer());

async function sendWithRetries<T>(
  path: string,
  init: RequestInit,
  delays: readonly number[],
  read: (response: Response) => Promise<T>,
): Promise<Result<T, RelayProblem>> {
  for (const delay of delays) {
    await pause(delay);
    try {
      const response = await fetch(path, { ...init, cache: "no-store" });
      if (response.status < SERVER_ERROR_MIN_STATUS) {
        return response.ok ? ok(await read(response)) : fail("refused");
      }
    } catch (error) {
      if (error instanceof SyntaxError) {
        return fail("refused");
      }
    }
  }
  return fail("unreachable");
}

/** Puts a sealed reply into the request's mailbox; the response says when the relay received it. */
export async function postReply(
  requestIdHex: string,
  sealed: Uint8Array,
): Promise<Result<PostReplyResponse, RelayProblem>> {
  const received = await sendWithRetries(
    mailboxPath(requestIdHex),
    { method: "POST", headers: { "Content-Type": OCTET_STREAM_MEDIA_TYPE }, body: sealed.slice() },
    RELAY_RETRY_DELAYS_MS,
    readJson,
  );
  if (!received.ok) {
    return received;
  }
  const receivedAt = receivedAtOf(received.value);
  return receivedAt === undefined ? fail("refused") : ok({ receivedAt });
}

function receivedAtOf(value: unknown): number | undefined {
  return isRecord(value) && typeof value.receivedAt === "number" ? value.receivedAt : undefined;
}

function readListed(entry: unknown): ListedReply | null {
  const receivedAt = receivedAtOf(entry);
  return isRecord(entry) &&
    typeof entry.digest === "string" &&
    typeof entry.size === "number" &&
    receivedAt !== undefined
    ? { digest: entry.digest, size: entry.size, receivedAt }
    : null;
}

/**
 * Lists the replies in a mailbox, readable only with the request's read token, and fetches each
 * one whose digest is not in `known`. A reply whose fetch fails is left for the next call.
 */
export async function fetchReplies(
  requestIdHex: string,
  token: Uint8Array,
  known: ReadonlySet<string>,
): Promise<Result<RelayReply[], RelayProblem>> {
  const headers = { [READ_TOKEN_HEADER]: toHex(token) };
  const received = await sendWithRetries(
    mailboxPath(requestIdHex),
    { headers },
    SINGLE_TRY,
    readJson,
  );
  if (!received.ok) {
    return received;
  }
  const listed = isRecord(received.value)
    ? (received.value as Partial<GetRepliesResponse>).answers
    : undefined;
  if (!Array.isArray(listed)) {
    return fail("refused");
  }
  const fresh = listed
    .map(readListed)
    .filter((entry): entry is ListedReply => entry !== null && !known.has(entry.digest));
  const replies: RelayReply[] = [];
  for (const { digest, receivedAt } of fresh) {
    const sealed = await sendWithRetries(
      replyPath(requestIdHex, digest),
      { headers },
      SINGLE_TRY,
      readBytes,
    );
    if (sealed.ok) {
      replies.push({ key: digest, sealed: sealed.value, receivedAt });
    }
  }
  return ok(replies);
}

/** The relay's clock in Unix seconds, asked once. */
export async function fetchRelayNow(): Promise<Result<number, RelayProblem>> {
  const received = await sendWithRetries(NOW_PATH, {}, SINGLE_TRY, readJson);
  if (!received.ok) {
    return received;
  }
  const now = isRecord(received.value)
    ? (received.value as Partial<GetNowResponse>).now
    : undefined;
  return typeof now === "number" && Number.isSafeInteger(now) ? ok(now) : fail("refused");
}

/** Seconds to wait before the next mailbox check, given how long the page has been waiting. */
export function pollDelaySeconds(waitedSeconds: number): number {
  let current: (typeof POLL_SCHEDULE)[number] = POLL_SCHEDULE[0];
  for (const step of POLL_SCHEDULE) {
    if (waitedSeconds >= step.afterSeconds) {
      current = step;
    }
  }
  return current.everySeconds;
}

/** The delay as milliseconds, for a timer. */
export function pollDelayMilliseconds(waitedSeconds: number): number {
  return pollDelaySeconds(waitedSeconds) * MILLISECONDS_PER_SECOND;
}
