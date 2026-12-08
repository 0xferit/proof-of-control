import { OCTET_STREAM_MEDIA_TYPE } from "../media-types";
import { toHex } from "../protocol/hex";
import { MILLISECONDS_PER_SECOND, POLL_SCHEDULE, RELAY_RETRY_DELAYS_MS } from "../protocol/policy";
import { fail, ok, type Result } from "../protocol/result";
import {
  answerPath,
  type GetAnswersResponse,
  type ListedAnswer,
  mailboxPath,
  type PostAnswerResponse,
  READ_TOKEN_HEADER,
  SERVER_ERROR_MIN_STATUS,
} from "./contract";

/** `unreachable`: no usable reply after the tries; `refused`: a reply the client cannot use, such as a client error, a host with no relay or a malformed success. */
export type RelayProblem = "unreachable" | "refused";

/** A sealed answer in a mailbox; `key` is the digest the relay listed it under. */
export type RelayAnswer = { key: string; sealed: Uint8Array } & PostAnswerResponse;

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

/** Puts a sealed answer into the request's mailbox; the reply says when the relay received it. */
export async function postAnswer(
  requestIdHex: string,
  sealed: Uint8Array,
): Promise<Result<PostAnswerResponse, RelayProblem>> {
  const reply = await sendWithRetries(
    mailboxPath(requestIdHex),
    { method: "POST", headers: { "Content-Type": OCTET_STREAM_MEDIA_TYPE }, body: sealed.slice() },
    RELAY_RETRY_DELAYS_MS,
    readJson,
  );
  if (!reply.ok) {
    return reply;
  }
  const receivedAt = receivedAtOf(reply.value);
  return receivedAt === undefined ? fail("refused") : ok({ receivedAt });
}

function receivedAtOf(value: unknown): number | undefined {
  return isRecord(value) && typeof value.receivedAt === "number" ? value.receivedAt : undefined;
}

function readListed(entry: unknown): ListedAnswer | null {
  const receivedAt = receivedAtOf(entry);
  return isRecord(entry) &&
    typeof entry.digest === "string" &&
    typeof entry.size === "number" &&
    receivedAt !== undefined
    ? { digest: entry.digest, size: entry.size, receivedAt }
    : null;
}

/**
 * Lists the answers in a mailbox, readable only with the request's read token, and fetches each
 * one whose digest is not in `known`. An answer whose fetch fails is left for the next call.
 */
export async function fetchAnswers(
  requestIdHex: string,
  token: Uint8Array,
  known: ReadonlySet<string>,
): Promise<Result<RelayAnswer[], RelayProblem>> {
  const headers = { [READ_TOKEN_HEADER]: toHex(token) };
  const reply = await sendWithRetries(mailboxPath(requestIdHex), { headers }, SINGLE_TRY, readJson);
  if (!reply.ok) {
    return reply;
  }
  const listed = isRecord(reply.value)
    ? (reply.value as Partial<GetAnswersResponse>).answers
    : undefined;
  if (!Array.isArray(listed)) {
    return fail("refused");
  }
  const fresh = listed
    .map(readListed)
    .filter((entry): entry is ListedAnswer => entry !== null && !known.has(entry.digest));
  const answers: RelayAnswer[] = [];
  for (const { digest, receivedAt } of fresh) {
    const sealed = await sendWithRetries(
      answerPath(requestIdHex, digest),
      { headers },
      SINGLE_TRY,
      readBytes,
    );
    if (sealed.ok) {
      answers.push({ key: digest, sealed: sealed.value, receivedAt });
    }
  }
  return ok(answers);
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
