import { JSON_MEDIA_TYPE } from "../media-types";
import { decodeBase58, encodeBase58 } from "../protocol/base58";
import { toHex } from "../protocol/hex";
import { MILLISECONDS_PER_SECOND, POLL_SCHEDULE, RELAY_RETRY_DELAYS_MS } from "../protocol/policy";
import { fail, ok, type Result } from "../protocol/result";
import {
  type GetAnswersResponse,
  mailboxPath,
  type PostAnswerRequest,
  type PostAnswerResponse,
  READ_TOKEN_HEADER,
  SERVER_ERROR_MIN_STATUS,
} from "./contract";

/** `unreachable`: no usable reply after the tries; `refused`: a reply the client cannot use, such as a client error, a host with no relay or a malformed success. */
export type RelayProblem = "unreachable" | "refused";

/** A sealed answer in a mailbox; `key` is its base58 text, unique per answer. */
export type RelayAnswer = { key: string; sealed: Uint8Array } & PostAnswerResponse;

const SINGLE_TRY = [0] as const;
const JSON_HEADERS = { "Content-Type": JSON_MEDIA_TYPE };

function pause(milliseconds: number): Promise<void> {
  return milliseconds === 0
    ? Promise.resolve()
    : new Promise((resolve) => setTimeout(resolve, milliseconds));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

async function sendWithRetries(
  path: string,
  init: RequestInit,
  delays: readonly number[],
): Promise<Result<unknown, RelayProblem>> {
  for (const delay of delays) {
    await pause(delay);
    try {
      const response = await fetch(path, { ...init, cache: "no-store" });
      if (response.status < SERVER_ERROR_MIN_STATUS) {
        return response.ok ? ok(await response.json()) : fail("refused");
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
  const body: PostAnswerRequest = { sealed: encodeBase58(sealed) };
  const reply = await sendWithRetries(
    mailboxPath(requestIdHex),
    { method: "POST", headers: JSON_HEADERS, body: JSON.stringify(body) },
    RELAY_RETRY_DELAYS_MS,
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

function readAnswer(entry: unknown): RelayAnswer | null {
  const receivedAt = receivedAtOf(entry);
  if (!isRecord(entry) || typeof entry.sealed !== "string" || receivedAt === undefined) {
    return null;
  }
  const sealed = decodeBase58(entry.sealed);
  return sealed === null ? null : { key: entry.sealed, sealed, receivedAt };
}

/** Lists the answers in a mailbox, readable only with the request's read token. */
export async function fetchAnswers(
  requestIdHex: string,
  token: Uint8Array,
): Promise<Result<RelayAnswer[], RelayProblem>> {
  const reply = await sendWithRetries(
    mailboxPath(requestIdHex),
    { headers: { [READ_TOKEN_HEADER]: toHex(token) } },
    SINGLE_TRY,
  );
  if (!reply.ok) {
    return reply;
  }
  const answers = isRecord(reply.value)
    ? (reply.value as Partial<GetAnswersResponse>).answers
    : undefined;
  return Array.isArray(answers)
    ? ok(answers.map(readAnswer).filter((answer): answer is RelayAnswer => answer !== null))
    : fail("refused");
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
