import { afterEach, describe, expect, it, vi } from "vitest";
import { OCTET_STREAM_MEDIA_TYPE } from "../../src/media-types";
import { POLL_SCHEDULE } from "../../src/protocol/policy";
import { REQUEST_ID_BYTES } from "../../src/protocol/wire";
import { fetchRelayNow, fetchReplies, pollDelaySeconds, postReply } from "../../src/relay/client";
import { mailboxPath, NOW_PATH, RELAY_STATUS, replyPath } from "../../src/relay/contract";

const REQUEST_ID = "00".repeat(REQUEST_ID_BYTES);
const TOKEN = new Uint8Array(REQUEST_ID_BYTES);
const RECEIVED_AT = 1_700_000_000;
const POLLS = 2;

type Sent = { path: string; init: RequestInit | undefined };

function fakeRelay(routes: Record<string, () => Response>): Sent[] {
  const sent: Sent[] = [];
  vi.stubGlobal("fetch", async (path: string, init?: RequestInit) => {
    sent.push({ path, init });
    const route = routes[path];
    return route === undefined ? new Response(null, { status: RELAY_STATUS.notFound }) : route();
  });
  return sent;
}

const contentOf = (digest: string) => new TextEncoder().encode(digest);

function listing(...digests: string[]): () => Response {
  return () =>
    Response.json({
      answers: digests.map((digest) => ({
        digest,
        size: contentOf(digest).length,
        receivedAt: RECEIVED_AT,
      })),
      now: RECEIVED_AT,
    });
}

const bytesOf = (digest: string) => () => new Response(contentOf(digest));

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("postReply", () => {
  it("sends the sealed bytes as the body", async () => {
    const sealed = new Uint8Array([1, 2, 3]);
    const sent = fakeRelay({
      [mailboxPath(REQUEST_ID)]: () =>
        Response.json({ receivedAt: RECEIVED_AT }, { status: RELAY_STATUS.created }),
    });
    expect(await postReply(REQUEST_ID, sealed)).toEqual({
      ok: true,
      value: { receivedAt: RECEIVED_AT },
    });
    expect(sent).toHaveLength(1);
    expect(sent[0]?.init?.body).toEqual(sealed);
    expect(new Headers(sent[0]?.init?.headers).get("Content-Type")).toBe(OCTET_STREAM_MEDIA_TYPE);
  });
});

describe("fetchReplies", () => {
  it("fetches only the listed replies it does not already know", async () => {
    const sent = fakeRelay({
      [mailboxPath(REQUEST_ID)]: listing("aa", "bb"),
      [replyPath(REQUEST_ID, "aa")]: bytesOf("aa"),
      [replyPath(REQUEST_ID, "bb")]: bytesOf("bb"),
    });
    const fetched = await fetchReplies(REQUEST_ID, TOKEN, new Set(["aa"]));
    expect(fetched).toEqual({
      ok: true,
      value: [{ key: "bb", sealed: new TextEncoder().encode("bb"), receivedAt: RECEIVED_AT }],
    });
    expect(sent.map(({ path }) => path)).toEqual([
      mailboxPath(REQUEST_ID),
      replyPath(REQUEST_ID, "bb"),
    ]);
  });

  it("skips a listing entry whose digest is not a string or whose size is not a number", async () => {
    const sent = fakeRelay({
      [mailboxPath(REQUEST_ID)]: () =>
        Response.json({
          answers: [
            { digest: 7, size: 1, receivedAt: RECEIVED_AT },
            { digest: "aa", size: "1", receivedAt: RECEIVED_AT },
          ],
          now: RECEIVED_AT,
        }),
    });
    expect(await fetchReplies(REQUEST_ID, TOKEN, new Set())).toEqual({ ok: true, value: [] });
    expect(sent.map(({ path }) => path)).toEqual([mailboxPath(REQUEST_ID)]);
  });

  it("fetches each listed reply once across two polls", async () => {
    const sent = fakeRelay({
      [mailboxPath(REQUEST_ID)]: listing("aa"),
      [replyPath(REQUEST_ID, "aa")]: bytesOf("aa"),
    });
    const known = new Set<string>();
    for (let poll = 0; poll < POLLS; poll += 1) {
      const fetched = await fetchReplies(REQUEST_ID, TOKEN, known);
      for (const reply of fetched.ok ? fetched.value : []) {
        known.add(reply.key);
      }
    }
    expect(sent.filter(({ path }) => path === replyPath(REQUEST_ID, "aa"))).toHaveLength(1);
  });
  it("fetches a reply again on the next poll after its download failed", async () => {
    let downloads = 0;
    fakeRelay({
      [mailboxPath(REQUEST_ID)]: listing("aa"),
      [replyPath(REQUEST_ID, "aa")]: () => {
        downloads += 1;
        return downloads === 1
          ? new Response(null, { status: RELAY_STATUS.tooManyRequests })
          : bytesOf("aa")();
      },
    });
    const known = new Set<string>();
    const first = await fetchReplies(REQUEST_ID, TOKEN, known);
    expect(first).toEqual({ ok: true, value: [] });
    const second = await fetchReplies(REQUEST_ID, TOKEN, known);
    expect(second.ok && second.value.map(({ key }) => key)).toEqual(["aa"]);
  });
});

describe("pollDelaySeconds", () => {
  it("slows down exactly when the waiting page passes each step of the schedule", () => {
    const [first, second, third] = POLL_SCHEDULE;
    expect(pollDelaySeconds(0)).toBe(first.everySeconds);
    expect(pollDelaySeconds(second.afterSeconds - 1)).toBe(first.everySeconds);
    expect(pollDelaySeconds(second.afterSeconds)).toBe(second.everySeconds);
    expect(pollDelaySeconds(third.afterSeconds - 1)).toBe(second.everySeconds);
    expect(pollDelaySeconds(third.afterSeconds)).toBe(third.everySeconds);
  });
});

describe("fetchRelayNow", () => {
  it("gives the relay's clock, and refuses a response that carries no whole number", async () => {
    fakeRelay({ [NOW_PATH]: () => Response.json({ now: RECEIVED_AT }) });
    expect(await fetchRelayNow()).toEqual({ ok: true, value: RECEIVED_AT });
    fakeRelay({ [NOW_PATH]: () => Response.json({ now: "soon" }) });
    expect(await fetchRelayNow()).toEqual({ ok: false, problem: "refused" });
  });
});
