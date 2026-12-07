import { decodeBase58, encodeBase58 } from "../protocol/base58";
import { nowSeconds } from "../protocol/clock";
import { fromHex, toHex } from "../protocol/hex";
import { ANSWER_MAX_BYTES } from "../protocol/policy";
import { requestIdOf } from "../protocol/seal";
import { REQUEST_ID_BYTES } from "../protocol/wire";
import {
  CLIENT_ADDRESS_HEADER,
  type GetAnswersResponse,
  type GetNowResponse,
  mailboxPath,
  NOW_PATH,
  POST_BODY_MAX_BYTES,
  type PostAnswerRequest,
  type PostAnswerResponse,
  READ_TOKEN_HEADER,
  RELAY_STATUS,
} from "../relay/contract";
import { MAILBOX_BINDING } from "./bindings";
import type { Mailbox } from "./durable";
import { isFromSameOrigin, rateKey } from "./rules";

export { Mailbox } from "./durable";

type Env = { [MAILBOX_BINDING]: DurableObjectNamespace<Mailbox> };

const MAILBOX_PREFIX = mailboxPath("");
const PRIVATE_HEADERS = { "Cache-Control": "no-store" };

function isMailboxId(text: string): boolean {
  const bytes = fromHex(text);
  return bytes?.length === REQUEST_ID_BYTES && toHex(bytes) === text;
}

function reply(body: PostAnswerResponse | GetAnswersResponse | GetNowResponse, status: number) {
  return Response.json(body, { status, headers: PRIVATE_HEADERS });
}

function refuse(status: number): Response {
  return new Response(null, { status, headers: PRIVATE_HEADERS });
}

async function readBodyWithinLimit(request: Request, limit: number): Promise<string | null> {
  const reader = request.body?.getReader();
  const decoder = new TextDecoder();
  let text = "";
  let received = 0;
  while (reader !== undefined) {
    const chunk = await reader.read();
    if (chunk.done) {
      break;
    }
    received += chunk.value.length;
    if (received > limit) {
      await reader.cancel();
      return null;
    }
    text += decoder.decode(chunk.value, { stream: true });
  }
  return text + decoder.decode();
}

function parseSealed(body: string): PostAnswerRequest | { status: number } {
  let parsed: Partial<PostAnswerRequest> | null;
  try {
    parsed = JSON.parse(body);
  } catch {
    return { status: RELAY_STATUS.badRequest };
  }
  const sealed = parsed?.sealed;
  const bytes = typeof sealed === "string" ? decodeBase58(sealed) : null;
  if (typeof sealed !== "string" || bytes === null || bytes.length === 0) {
    return { status: RELAY_STATUS.badRequest };
  }
  if (bytes.length > ANSWER_MAX_BYTES) {
    return { status: RELAY_STATUS.tooLarge };
  }
  return encodeBase58(bytes) === sealed ? { sealed } : { status: RELAY_STATUS.badRequest };
}

async function postAnswer(request: Request, env: Env, id: string, key: string): Promise<Response> {
  if (!isFromSameOrigin(request)) {
    return refuse(RELAY_STATUS.forbidden);
  }
  const body = await readBodyWithinLimit(request, POST_BODY_MAX_BYTES);
  if (body === null) {
    return refuse(RELAY_STATUS.tooLarge);
  }
  const parsed = parseSealed(body);
  if ("status" in parsed) {
    return refuse(parsed.status);
  }
  const stored = await env[MAILBOX_BINDING].getByName(id).post(parsed.sealed, key);
  switch (stored.outcome) {
    case "stored":
      return reply({ receivedAt: stored.receivedAt }, RELAY_STATUS.created);
    case "full":
      return refuse(RELAY_STATUS.conflict);
    case "limited":
      return refuse(RELAY_STATUS.tooManyRequests);
  }
}

async function readAnswers(request: Request, env: Env, id: string, key: string): Promise<Response> {
  const token = fromHex(request.headers.get(READ_TOKEN_HEADER) ?? "");
  if (token?.length !== REQUEST_ID_BYTES || toHex(requestIdOf(token)) !== id) {
    return refuse(RELAY_STATUS.forbidden);
  }
  const read = await env[MAILBOX_BINDING].getByName(id).read(key);
  return read.outcome === "limited"
    ? refuse(RELAY_STATUS.tooManyRequests)
    : reply({ answers: read.answers, now: nowSeconds() }, RELAY_STATUS.ok);
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const { pathname } = new URL(request.url);
    if (pathname === NOW_PATH) {
      return request.method === "GET"
        ? reply({ now: nowSeconds() }, RELAY_STATUS.ok)
        : refuse(RELAY_STATUS.methodNotAllowed);
    }
    const id = pathname.slice(MAILBOX_PREFIX.length);
    if (!pathname.startsWith(MAILBOX_PREFIX) || !isMailboxId(id)) {
      return refuse(RELAY_STATUS.notFound);
    }
    const key = rateKey(request.headers.get(CLIENT_ADDRESS_HEADER) ?? "");
    switch (request.method) {
      case "POST":
        return postAnswer(request, env, id, key);
      case "GET":
        return readAnswers(request, env, id, key);
      default:
        return refuse(RELAY_STATUS.methodNotAllowed);
    }
  },
};
