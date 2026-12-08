import { createHash } from "node:crypto";
import { type APIRequestContext, expect, test } from "@playwright/test";
import { OCTET_STREAM_MEDIA_TYPE } from "../../src/media-types";
import {
  BYTES_PER_KIB,
  CLOCK_TOLERANCE_SECONDS,
  createChallenge,
  decodeLink,
  encodeLink,
  extractCode,
  KEY_BYTES,
  LIFETIME_SECONDS,
  MAILBOX_MAX_REPLIES,
  MILLISECONDS_PER_SECOND,
  nowSeconds,
  READS_PER_MINUTE,
  REPLY_MAX_BYTES,
  readToken,
  requestIdOfSecret,
  SECONDS_PER_HOUR,
  toHex,
  WRITES_PER_MINUTE,
} from "../../src/protocol";
import { sealBytes } from "../../src/protocol/seal";
import {
  API_ROOT,
  CLIENT_ADDRESS_HEADER,
  type GetRepliesResponse,
  mailboxPath,
  NOW_PATH,
  type PostReplyResponse,
  READ_TOKEN_HEADER,
  RELAY_STATUS,
  replyPath,
} from "../../src/relay/contract";
import { ROUTES, withFragment } from "../../src/ui/routes";
import { KEY_A } from "../support/fixtures";
import {
  chooseReplyFile,
  createRequest,
  downloadReplyFile,
  dropReplyFile,
  NAME,
  signerPage,
  WASM_REQUESTS,
  ZK_WAIT_MS,
} from "../support/flows";
import { addressOfKey } from "../support/sign";
import { RELAY_SITE } from "../support/site";
import { installTestWallet } from "../support/test-wallet";

const SEALED_SAMPLE_BYTES = 120;
const LARGE_REPLY_BYTES = 300 * BYTES_PER_KIB;
const RANDOM_FILL_MAX_BYTES = 65_536;
const OWN_ORIGIN = { Origin: RELAY_SITE.origin };
const POLL_WAIT_MS = 20_000;

function newMailbox() {
  const secret = crypto.getRandomValues(new Uint8Array(KEY_BYTES));
  const id = toHex(requestIdOfSecret(secret));
  return {
    id,
    path: mailboxPath(id),
    token: toHex(readToken(secret)),
  };
}

function randomSealed(bytes = SEALED_SAMPLE_BYTES): Uint8Array {
  const sealed = new Uint8Array(bytes);
  for (let offset = 0; offset < bytes; offset += RANDOM_FILL_MAX_BYTES) {
    crypto.getRandomValues(sealed.subarray(offset, offset + RANDOM_FILL_MAX_BYTES));
  }
  return sealed;
}

function digestOf(sealed: Uint8Array): string {
  return createHash("sha256").update(sealed).digest("hex");
}

const BINARY = { "Content-Type": OCTET_STREAM_MEDIA_TYPE };
const VERSION_ONE = 1;

function postSealed(
  request: APIRequestContext,
  mailbox: ReturnType<typeof newMailbox>,
  sealed: Uint8Array,
  headers: Record<string, string> = OWN_ORIGIN,
) {
  return request.post(mailbox.path, {
    headers: { ...BINARY, ...headers },
    data: Buffer.from(sealed),
  });
}

async function fetchSealed(
  request: APIRequestContext,
  mailbox: ReturnType<typeof newMailbox>,
  digest: string,
): Promise<Uint8Array> {
  const response = await request.get(replyPath(mailbox.id, digest), {
    headers: { [READ_TOKEN_HEADER]: mailbox.token },
  });
  expect(response.status()).toBe(RELAY_STATUS.ok);
  return new Uint8Array(await response.body());
}

function clientAt(index: number) {
  return { ...OWN_ORIGIN, [CLIENT_ADDRESS_HEADER]: `198.51.100.${index}` };
}

async function listReplies(request: APIRequestContext, mailbox: ReturnType<typeof newMailbox>) {
  const response = await request.get(mailbox.path, {
    headers: { [READ_TOKEN_HEADER]: mailbox.token },
  });
  expect(response.status()).toBe(RELAY_STATUS.ok);
  return (await response.json()) as GetRepliesResponse;
}

test("25. a mailbox is read only with its token, and a write needs this site's Origin header and a valid reply", async ({
  request,
}) => {
  const mailbox = newMailbox();
  const sealed = randomSealed();

  expect((await request.get(mailbox.path)).status()).toBe(RELAY_STATUS.forbidden);
  const wrongToken = newMailbox().token;
  const guessed = await request.get(mailbox.path, { headers: { [READ_TOKEN_HEADER]: wrongToken } });
  expect(guessed.status()).toBe(RELAY_STATUS.forbidden);

  const foreign = await postSealed(request, mailbox, sealed, {
    Origin: "https://elsewhere.example",
  });
  expect(foreign.status()).toBe(RELAY_STATUS.forbidden);
  expect((await postSealed(request, mailbox, sealed, {})).status()).toBe(RELAY_STATUS.forbidden);
  const asJson = await request.post(mailbox.path, { headers: OWN_ORIGIN, data: { sealed: "x" } });
  expect(asJson.status()).toBe(RELAY_STATUS.badRequest);
  expect((await postSealed(request, mailbox, new Uint8Array())).status()).toBe(
    RELAY_STATUS.badRequest,
  );
  expect((await listReplies(request, mailbox)).answers).toEqual([]);
});

test("25a. refuses a reply over the cap with 413", async ({ request }) => {
  const mailbox = newMailbox();
  const oversized = await postSealed(request, mailbox, randomSealed(REPLY_MAX_BYTES + 1));
  expect(oversized.status()).toBe(RELAY_STATUS.tooLarge);
  expect((await listReplies(request, mailbox)).answers).toEqual([]);
});

test("25b. lists metadata and serves one reply by digest", async ({ request }) => {
  const mailbox = newMailbox();
  const sealed = randomSealed();
  const stored = await postSealed(request, mailbox, sealed);
  expect(stored.status()).toBe(RELAY_STATUS.created);
  const { receivedAt } = (await stored.json()) as PostReplyResponse;
  const listed = await listReplies(request, mailbox);
  expect(listed.answers).toEqual([{ digest: digestOf(sealed), size: sealed.length, receivedAt }]);
  expect(listed.now).toBeGreaterThanOrEqual(receivedAt);
  expect(await fetchSealed(request, mailbox, digestOf(sealed))).toEqual(sealed);
  const unknown = await request.get(replyPath(mailbox.id, digestOf(randomSealed())), {
    headers: { [READ_TOKEN_HEADER]: mailbox.token },
  });
  expect(unknown.status()).toBe(RELAY_STATUS.notFound);
});

test("25c. refuses a fetch without the read token", async ({ request }) => {
  const mailbox = newMailbox();
  const sealed = randomSealed();
  await postSealed(request, mailbox, sealed);
  const path = replyPath(mailbox.id, digestOf(sealed));
  expect((await request.get(path)).status()).toBe(RELAY_STATUS.forbidden);
  const wrong = await request.get(path, { headers: { [READ_TOKEN_HEADER]: newMailbox().token } });
  expect(wrong.status()).toBe(RELAY_STATUS.forbidden);
});

test("25d. stores and returns a 300 KiB reply", async ({ request }) => {
  const mailbox = newMailbox();
  const sealed = randomSealed(LARGE_REPLY_BYTES);
  expect((await postSealed(request, mailbox, sealed)).status()).toBe(RELAY_STATUS.created);
  expect(await fetchSealed(request, mailbox, digestOf(sealed))).toEqual(sealed);
});

test("26. the same reply posted twice is listed once, and a full mailbox refuses more", async ({
  request,
}) => {
  const mailbox = newMailbox();
  const first = randomSealed();
  const original = (await (
    await postSealed(request, mailbox, first, clientAt(1))
  ).json()) as PostReplyResponse;
  const repeated = await postSealed(request, mailbox, first, clientAt(1));
  expect(repeated.status()).toBe(RELAY_STATUS.created);
  expect(((await repeated.json()) as PostReplyResponse).receivedAt).toBe(original.receivedAt);

  for (let sent = 1; sent < MAILBOX_MAX_REPLIES; sent += 1) {
    const reply = await postSealed(request, mailbox, randomSealed(), clientAt(sent + 1));
    expect(reply.status()).toBe(RELAY_STATUS.created);
  }
  const overflow = await postSealed(
    request,
    mailbox,
    randomSealed(),
    clientAt(MAILBOX_MAX_REPLIES + 1),
  );
  expect(overflow.status()).toBe(RELAY_STATUS.conflict);
  const listed = await listReplies(request, mailbox);
  expect(listed.answers).toHaveLength(MAILBOX_MAX_REPLIES);
  expect(listed.answers[0]?.digest).toBe(digestOf(first));
});

test("27. one address is limited per minute without limiting another", async ({ request }) => {
  const mailbox = newMailbox();
  const fromBusyAddress = (sealed: Uint8Array) => postSealed(request, mailbox, sealed, clientAt(1));
  for (let sent = 0; sent < WRITES_PER_MINUTE; sent += 1) {
    expect((await fromBusyAddress(randomSealed())).status()).toBe(RELAY_STATUS.created);
  }
  expect((await fromBusyAddress(randomSealed())).status()).toBe(RELAY_STATUS.tooManyRequests);
  const fromOtherAddress = await postSealed(request, mailbox, randomSealed(), clientAt(2));
  expect(fromOtherAddress.status()).toBe(RELAY_STATUS.created);
});

test("27a. reads of replies by digest count against the per-address read limit", async ({
  request,
}) => {
  const mailbox = newMailbox();
  const sealed = randomSealed();
  await postSealed(request, mailbox, sealed);
  const read = () =>
    request.get(replyPath(mailbox.id, digestOf(sealed)), {
      headers: { [READ_TOKEN_HEADER]: mailbox.token, [CLIENT_ADDRESS_HEADER]: "198.51.100.1" },
    });
  for (let sent = 0; sent < READS_PER_MINUTE; sent += 1) {
    expect((await read()).status()).toBe(RELAY_STATUS.ok);
  }
  expect((await read()).status()).toBe(RELAY_STATUS.tooManyRequests);
});

test("28. unknown paths, malformed mailbox ids and unsupported methods are refused", async ({
  request,
}) => {
  const mailbox = newMailbox();
  expect((await request.get(`${NOW_PATH}x`)).status()).toBe(RELAY_STATUS.notFound);
  expect((await request.get(mailboxPath("not-a-mailbox"))).status()).toBe(RELAY_STATUS.notFound);
  expect((await request.get(mailboxPath(mailbox.id.toUpperCase()))).status()).toBe(
    RELAY_STATUS.notFound,
  );
  expect((await request.post(NOW_PATH, { headers: OWN_ORIGIN })).status()).toBe(
    RELAY_STATUS.methodNotAllowed,
  );
  expect((await request.delete(mailbox.path, { headers: OWN_ORIGIN })).status()).toBe(
    RELAY_STATUS.methodNotAllowed,
  );
  const notADigest = replyPath(mailbox.id, "not-a-digest");
  const withToken = { headers: { [READ_TOKEN_HEADER]: mailbox.token } };
  expect((await request.get(notADigest, withToken)).status()).toBe(RELAY_STATUS.notFound);
  expect(
    (
      await request.post(replyPath(mailbox.id, digestOf(randomSealed())), { headers: OWN_ORIGIN })
    ).status(),
  ).toBe(RELAY_STATUS.methodNotAllowed);
});

test("23. a reply reaches the requester without a paste and the signer sees Done", async ({
  browser,
  page,
}) => {
  const link = await createRequest(page);
  const signer = await signerPage(browser, link, { privateKeys: [KEY_A] });
  await signer.page.getByTestId("continue").click();
  await expect(signer.page.getByTestId("done")).toBeVisible({ timeout: ZK_WAIT_MS });
  await expect(signer.page.getByTestId("reply-file")).toHaveCount(0);
  const verdict = page.getByTestId("verdict");
  await expect(verdict).toHaveAttribute("data-kind", "signed", { timeout: POLL_WAIT_MS });
  await expect(verdict.locator("svg.check")).toBeVisible();
});

test("24. a refused relay gives the signer a file, and dropping it on the waiting page shows the verdict", async ({
  browser,
  page,
}) => {
  const link = await createRequest(page);
  const signer = await signerPage(browser, link, { privateKeys: [KEY_A] });
  await signer.page.route(`**${API_ROOT}/**`, (route) => route.abort());
  await signer.page.getByTestId("continue").click();
  await expect(signer.page.getByTestId("handoff")).toBeVisible({ timeout: ZK_WAIT_MS });
  await dropReplyFile(page, await downloadReplyFile(signer.page));
  await expect(page.getByTestId("verdict")).toHaveAttribute("data-kind", "signed", {
    timeout: ZK_WAIT_MS,
  });
});

test("24b. a signer who asks for a file uploads nothing, and the file gives the requester the verdict", async ({
  browser,
  page,
}) => {
  const link = await createRequest(page);
  const signer = await signerPage(browser, link, { privateKeys: [KEY_A] });
  const uploads: string[] = [];
  signer.page.on("request", (sent) => {
    if (sent.method() === "POST") uploads.push(sent.url());
  });
  await signer.page.getByTestId("file-only").check();
  await signer.page.getByTestId("continue").click();
  await expect(signer.page.getByTestId("handoff")).toBeVisible({ timeout: ZK_WAIT_MS });
  const file = await downloadReplyFile(signer.page);
  expect(uploads).toEqual([]);
  await expect(page.getByTestId("verdict")).toHaveCount(0);
  await chooseReplyFile(page, file);
  await expect(page.getByTestId("verdict")).toHaveAttribute("data-kind", "signed", {
    timeout: ZK_WAIT_MS,
  });
});

test("24a. a full mailbox offers the file without retrying", async ({ browser, page, request }) => {
  const link = await createRequest(page);
  const code = extractCode(new URL(link).hash);
  const decoded = code === null ? null : decodeLink(code);
  if (decoded === null || !decoded.ok) throw new Error("the signer link does not decode");
  const requestIdHex = toHex(decoded.value.challenge.requestId);
  for (let sent = 0; sent < MAILBOX_MAX_REPLIES; sent += 1) {
    const filler = await request.post(mailboxPath(requestIdHex), {
      headers: { ...BINARY, ...clientAt(sent + 1) },
      data: Buffer.from(randomSealed()),
    });
    expect(filler.status()).toBe(RELAY_STATUS.created);
  }
  const signer = await signerPage(browser, link, { privateKeys: [KEY_A] });
  let posts = 0;
  signer.page.on("request", (sent) => {
    if (sent.method() === "POST" && new URL(sent.url()).pathname === mailboxPath(requestIdHex)) {
      posts += 1;
    }
  });
  await signer.page.getByTestId("continue").click();
  await expect(signer.page.getByTestId("reply-file")).toBeVisible({ timeout: ZK_WAIT_MS });
  expect(posts).toBe(1);
});

test("29. when the relay's clock never answers, a proof it receives after the request ran out is reported as too late", async ({
  browser,
}) => {
  const secondsPastExpiry = 60;
  const lifetime = 1;
  const createdAt =
    nowSeconds() - LIFETIME_SECONDS[lifetime] - CLOCK_TOLERANCE_SECONDS - secondsPastExpiry;
  const { challenge } = createChallenge(
    { name: NAME, reason: "Before a payment", expected: addressOfKey(KEY_A), lifetime },
    createdAt,
  );
  const link = `${RELAY_SITE.origin}${withFragment(ROUTES.sign, encodeLink({ type: "challenge", challenge }))}`;
  const page = await (await browser.newContext()).newPage();
  const signersClock = new Date((createdAt + secondsPastExpiry) * MILLISECONDS_PER_SECOND);
  await page.clock.install({ time: signersClock });
  await page.route(`**${NOW_PATH}`, () => {});
  await installTestWallet(page, { privateKeys: [KEY_A] });
  await page.goto(link);
  await page.getByTestId("continue").click();
  await expect(page.getByTestId("problem")).toContainText("ran out before your proof arrived", {
    timeout: ZK_WAIT_MS,
  });
  await expect(page.getByTestId("done")).toHaveCount(0);
});

test("30. a version 1 reply on the relay shows as a reply that could not be checked", async ({
  page,
  request,
}) => {
  const link = await createRequest(page);
  const code = extractCode(new URL(link).hash);
  const decoded = code === null ? null : decodeLink(code);
  if (decoded === null || !decoded.ok) throw new Error("the signer link does not decode");
  const { challenge } = decoded.value;
  const versionOne = await sealBytes(challenge, new Uint8Array([VERSION_ONE, ...randomSealed()]));
  const posted = await request.post(mailboxPath(toHex(challenge.requestId)), {
    headers: { ...BINARY, ...clientAt(1) },
    data: Buffer.from(versionOne),
  });
  expect(posted.status()).toBe(RELAY_STATUS.created);
  await expect(page.getByTestId("unchecked-count")).toHaveText("1 reply could not be checked.", {
    timeout: POLL_WAIT_MS,
  });
  await expect(page.getByTestId("verdict")).toHaveCount(0);
});

test("31. the waiting page says it is checking while the checker loads", async ({
  browser,
  page,
}) => {
  let releaseChecker = (): void => {};
  const checkerHeld = new Promise<void>((resolve) => {
    releaseChecker = resolve;
  });
  await page.route(WASM_REQUESTS, async (route) => {
    await checkerHeld;
    await route.continue();
  });
  const link = await createRequest(page);
  const signer = await signerPage(browser, link, { privateKeys: [KEY_A] });
  await signer.page.getByTestId("continue").click();
  await expect(page.getByTestId("verifying")).toHaveText("Checking their reply.", {
    timeout: ZK_WAIT_MS,
  });
  releaseChecker();
  await expect(page.getByTestId("verdict")).toHaveAttribute("data-kind", "signed", {
    timeout: ZK_WAIT_MS,
  });
  await expect(page.getByTestId("verifying")).toBeEmpty();
});

test("32. the how-it-works dialog opens, names the relay and closes", async ({ page }) => {
  await page.goto("/");
  const how = page.getByTestId("how");
  await expect(how).toBeHidden();
  await page.getByTestId("how-open").click();
  await how.locator("summary").click();
  await expect(how.getByRole("listitem")).toHaveCount(5);
  await expect(how).toContainText("sends it to the relay");
  await expect(how.locator("svg")).toContainText("relay");
  await how.getByRole("button", { name: "Close" }).click();
  await expect(how).toBeHidden();
});

test("33. a signer whose device clock is hours ahead still sees a fresh request as fresh", async ({
  browser,
  page,
}) => {
  const link = await createRequest(page, { lifetime: "1" });
  const signer = await (await browser.newContext()).newPage();
  const aheadMilliseconds = 3 * SECONDS_PER_HOUR * MILLISECONDS_PER_SECOND;
  await signer.clock.install({ time: Date.now() + aheadMilliseconds });
  await signer.goto(link);
  await expect(signer.getByTestId("their-message")).toBeVisible();
  await expect(signer.getByTestId("expired")).toHaveCount(0);
});
