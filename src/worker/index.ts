import { OCTET_STREAM_MEDIA_TYPE } from "../media-types";
import { nowSeconds } from "../protocol/clock";
import { fromHex, toHex } from "../protocol/hex";
import { ANSWER_MAX_BYTES } from "../protocol/policy";
import { requestIdOf } from "../protocol/seal";
import { REQUEST_ID_BYTES, SHA256_BYTES } from "../protocol/wire";
import {
  CLIENT_ADDRESS_HEADER,
  type GetAnswersResponse,
  type GetNowResponse,
  NOW_PATH,
  type PostAnswerResponse,
  parseRelayPath,
  READ_TOKEN_HEADER,
  RELAY_STATUS,
} from "../relay/contract";
import { MAILBOX_BINDING } from "./bindings";
import type { Mailbox } from "./durable";
import { isFromSameOrigin, rateKey } from "./rules";

export { Mailbox } from "./durable";

type Env = { [MAILBOX_BINDING]: DurableObjectNamespace<Mailbox> };

const PRIVATE_HEADERS = { "Cache-Control": "no-store" };

function isHexOfLength(text: string, bytes: number): boolean {
  const decoded = fromHex(text);
  return decoded?.length === bytes && toHex(decoded) === text;
}

function reply(body: PostAnswerResponse | GetAnswersResponse | GetNowResponse, status: number) {
  return Response.json(body, { status, headers: PRIVATE_HEADERS });
}

function refuse(status: number): Response {
  return new Response(null, { status, headers: PRIVATE_HEADERS });
}

function refuseLimited(): Response {
  return refuse(RELAY_STATUS.tooManyRequests);
}

async function readBodyWithinLimit(request: Request, limit: number): Promise<Uint8Array | null> {
  const reader = request.body?.getReader();
  const chunks: Uint8Array[] = [];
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
    chunks.push(chunk.value);
  }
  const body = new Uint8Array(received);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.length;
  }
  return body;
}

async function postAnswer(request: Request, env: Env, id: string, key: string): Promise<Response> {
  if (!isFromSameOrigin(request)) {
    return refuse(RELAY_STATUS.forbidden);
  }
  if (request.headers.get("Content-Type") !== OCTET_STREAM_MEDIA_TYPE) {
    return refuse(RELAY_STATUS.badRequest);
  }
  const sealed = await readBodyWithinLimit(request, ANSWER_MAX_BYTES);
  if (sealed === null) {
    return refuse(RELAY_STATUS.tooLarge);
  }
  if (sealed.length === 0) {
    return refuse(RELAY_STATUS.badRequest);
  }
  const stored = await env[MAILBOX_BINDING].getByName(id).post(sealed, key);
  switch (stored.outcome) {
    case "stored":
      return reply({ receivedAt: stored.receivedAt }, RELAY_STATUS.created);
    case "full":
      return refuse(RELAY_STATUS.conflict);
    case "limited":
      return refuseLimited();
  }
}

function holdsReadToken(request: Request, id: string): boolean {
  const token = fromHex(request.headers.get(READ_TOKEN_HEADER) ?? "");
  return token?.length === REQUEST_ID_BYTES && toHex(requestIdOf(token)) === id;
}

async function listAnswers(env: Env, id: string, key: string): Promise<Response> {
  const listed = await env[MAILBOX_BINDING].getByName(id).list(key);
  return listed.outcome === "limited"
    ? refuseLimited()
    : reply({ answers: listed.answers, now: nowSeconds() }, RELAY_STATUS.ok);
}

async function fetchAnswer(env: Env, id: string, digest: string, key: string): Promise<Response> {
  const found = await env[MAILBOX_BINDING].getByName(id).answer(digest, key);
  switch (found.outcome) {
    case "answer":
      return new Response(found.sealed, {
        status: RELAY_STATUS.ok,
        headers: { ...PRIVATE_HEADERS, "Content-Type": OCTET_STREAM_MEDIA_TYPE },
      });
    case "missing":
      return refuse(RELAY_STATUS.notFound);
    case "limited":
      return refuseLimited();
  }
}

function mailboxRoute(request: Request, env: Env, id: string, key: string): Promise<Response> {
  switch (request.method) {
    case "POST":
      return postAnswer(request, env, id, key);
    case "GET":
      return listAnswers(env, id, key);
    default:
      return Promise.resolve(refuse(RELAY_STATUS.methodNotAllowed));
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const { pathname } = new URL(request.url);
    if (pathname === NOW_PATH) {
      return request.method === "GET"
        ? reply({ now: nowSeconds() }, RELAY_STATUS.ok)
        : refuse(RELAY_STATUS.methodNotAllowed);
    }
    const route = parseRelayPath(pathname);
    if (route === null || !isHexOfLength(route.requestIdHex, REQUEST_ID_BYTES)) {
      return refuse(RELAY_STATUS.notFound);
    }
    const { requestIdHex: id, digestHex: digest } = route;
    if (request.method === "GET" && !holdsReadToken(request, id)) {
      return refuse(RELAY_STATUS.forbidden);
    }
    const key = rateKey(request.headers.get(CLIENT_ADDRESS_HEADER) ?? "");
    if (digest === undefined) {
      return mailboxRoute(request, env, id, key);
    }
    if (!isHexOfLength(digest, SHA256_BYTES)) {
      return refuse(RELAY_STATUS.notFound);
    }
    return request.method === "GET"
      ? fetchAnswer(env, id, digest, key)
      : refuse(RELAY_STATUS.methodNotAllowed);
  },
};
