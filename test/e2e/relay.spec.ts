import { createHash } from "node:crypto";
import { type APIRequestContext, expect, test } from "@playwright/test";
import { OCTET_STREAM_MEDIA_TYPE } from "../../src/media-types";
import {
  ANSWER_MAX_BYTES,
  BYTES_PER_KIB,
  CLOCK_TOLERANCE_SECONDS,
  createChallenge,
  decodeLink,
  encodeLink,
  extractCode,
  KEY_BYTES,
  LIFETIME_SECONDS,
  MAILBOX_MAX_ANSWERS,
  MILLISECONDS_PER_SECOND,
  nowSeconds,
  READS_PER_MINUTE,
  readToken,
  requestIdOfSecret,
  toHex,
  WRITES_PER_MINUTE,
} from "../../src/protocol";
import { sealBytes } from "../../src/protocol/seal";
import {
  API_ROOT,
  answerPath,
  CLIENT_ADDRESS_HEADER,
  type GetAnswersResponse,
  mailboxPath,
  NOW_PATH,
  type PostAnswerResponse,
  READ_TOKEN_HEADER,
  RELAY_STATUS,
} from "../../src/relay/contract";
import { ROUTES, withFragment } from "../../src/ui/routes";
import { KEY_A } from "../support/fixtures";
import {
  createRequest,
  downloadAnswerFile,
  dropAnswerFile,
  NAME,
  PROVING_WAIT_MS,
  signerPage,
  WASM_REQUESTS,
} from "../support/flows";
import { addressOfKey } from "../support/sign";
import { RELAY_SITE } from "../support/site";
import { installTestWallet } from "../support/test-wallet";

const SEALED_SAMPLE_BYTES = 120;
const LARGE_ANSWER_BYTES = 300 * BYTES_PER_KIB;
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
  const response = await request.get(answerPath(mailbox.id, digest), {
    headers: { [READ_TOKEN_HEADER]: mailbox.token },
  });
  expect(response.status()).toBe(RELAY_STATUS.ok);
  return new Uint8Array(await response.body());
}

function clientAt(index: number) {
  return { ...OWN_ORIGIN, [CLIENT_ADDRESS_HEADER]: `198.51.100.${index}` };
}

async function listAnswers(request: APIRequestContext, mailbox: ReturnType<typeof newMailbox>) {
  const response = await request.get(mailbox.path, {
    headers: { [READ_TOKEN_HEADER]: mailbox.token },
  });
  expect(response.status()).toBe(RELAY_STATUS.ok);
  return (await response.json()) as GetAnswersResponse;
}

test("25. a mailbox is read only with its token, and a write needs this site's Origin header and a valid answer", async ({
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
  expect((await listAnswers(request, mailbox)).answers).toEqual([]);
});

test("25a. refuses an answer over the cap with 413", async ({ request }) => {
  const mailbox = newMailbox();
  const oversized = await postSealed(request, mailbox, randomSealed(ANSWER_MAX_BYTES + 1));
  expect(oversized.status()).toBe(RELAY_STATUS.tooLarge);
  expect((await listAnswers(request, mailbox)).answers).toEqual([]);
});

test("25b. lists metadata and serves one answer by digest", async ({ request }) => {
  const mailbox = newMailbox();
  const sealed = randomSealed();
  const stored = await postSealed(request, mailbox, sealed);
  expect(stored.status()).toBe(RELAY_STATUS.created);
  const { receivedAt } = (await stored.json()) as PostAnswerResponse;
  const listed = await listAnswers(request, mailbox);
  expect(listed.answers).toEqual([{ digest: digestOf(sealed), size: sealed.length, receivedAt }]);
  expect(listed.now).toBeGreaterThanOrEqual(receivedAt);
  expect(await fetchSealed(request, mailbox, digestOf(sealed))).toEqual(sealed);
  const unknown = await request.get(answerPath(mailbox.id, digestOf(randomSealed())), {
    headers: { [READ_TOKEN_HEADER]: mailbox.token },
  });
  expect(unknown.status()).toBe(RELAY_STATUS.notFound);
});

test("25c. refuses a fetch without the read token", async ({ request }) => {
  const mailbox = newMailbox();
  const sealed = randomSealed();
  await postSealed(request, mailbox, sealed);
  const path = answerPath(mailbox.id, digestOf(sealed));
  expect((await request.get(path)).status()).toBe(RELAY_STATUS.forbidden);
  const wrong = await request.get(path, { headers: { [READ_TOKEN_HEADER]: newMailbox().token } });
  expect(wrong.status()).toBe(RELAY_STATUS.forbidden);
});

test("25d. stores and returns a 300 KiB answer", async ({ request }) => {
  const mailbox = newMailbox();
  const sealed = randomSealed(LARGE_ANSWER_BYTES);
  expect((await postSealed(request, mailbox, sealed)).status()).toBe(RELAY_STATUS.created);
  expect(await fetchSealed(request, mailbox, digestOf(sealed))).toEqual(sealed);
});

test("26. the same answer posted twice is listed once, and a full mailbox refuses more", async ({
  request,
}) => {
  const mailbox = newMailbox();
  const first = randomSealed();
  const original = (await (
    await postSealed(request, mailbox, first, clientAt(1))
  ).json()) as PostAnswerResponse;
  const repeated = await postSealed(request, mailbox, first, clientAt(1));
  expect(repeated.status()).toBe(RELAY_STATUS.created);
  expect(((await repeated.json()) as PostAnswerResponse).receivedAt).toBe(original.receivedAt);

  for (let sent = 1; sent < MAILBOX_MAX_ANSWERS; sent += 1) {
    const answer = await postSealed(request, mailbox, randomSealed(), clientAt(sent + 1));
    expect(answer.status()).toBe(RELAY_STATUS.created);
  }
  const overflow = await postSealed(
    request,
    mailbox,
    randomSealed(),
    clientAt(MAILBOX_MAX_ANSWERS + 1),
  );
  expect(overflow.status()).toBe(RELAY_STATUS.conflict);
  const listed = await listAnswers(request, mailbox);
  expect(listed.answers).toHaveLength(MAILBOX_MAX_ANSWERS);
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

test("27a. reads of answers by digest count against the per-address read limit", async ({
  request,
}) => {
  const mailbox = newMailbox();
  const sealed = randomSealed();
  await postSealed(request, mailbox, sealed);
  const read = () =>
    request.get(answerPath(mailbox.id, digestOf(sealed)), {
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
  const notADigest = answerPath(mailbox.id, "not-a-digest");
  const withToken = { headers: { [READ_TOKEN_HEADER]: mailbox.token } };
  expect((await request.get(notADigest, withToken)).status()).toBe(RELAY_STATUS.notFound);
  expect(
    (
      await request.post(answerPath(mailbox.id, digestOf(randomSealed())), { headers: OWN_ORIGIN })
    ).status(),
  ).toBe(RELAY_STATUS.methodNotAllowed);
});

test("23. an answer reaches the requester without a paste and the signer sees Done", async ({
  browser,
  page,
}) => {
  const link = await createRequest(page);
  const signer = await signerPage(browser, link, { privateKeys: [KEY_A] });
  await signer.page.getByTestId("continue").click();
  await expect(signer.page.getByTestId("done")).toBeVisible({ timeout: PROVING_WAIT_MS });
  await expect(signer.page.getByTestId("answer-file")).toHaveCount(0);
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
  await expect(signer.page.getByTestId("handoff")).toBeVisible({ timeout: PROVING_WAIT_MS });
  await dropAnswerFile(page, await downloadAnswerFile(signer.page));
  await expect(page.getByTestId("verdict")).toHaveAttribute("data-kind", "signed");
});

test("24a. a full mailbox offers the file without retrying", async ({ browser, page, request }) => {
  const link = await createRequest(page);
  const code = extractCode(new URL(link).hash);
  const decoded = code === null ? null : decodeLink(code);
  if (decoded === null || !decoded.ok) throw new Error("the signer link does not decode");
  const requestIdHex = toHex(decoded.value.challenge.requestId);
  for (let sent = 0; sent < MAILBOX_MAX_ANSWERS; sent += 1) {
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
  await expect(signer.page.getByTestId("answer-file")).toBeVisible({ timeout: PROVING_WAIT_MS });
  expect(posts).toBe(1);
});

test("29. a proof the relay receives after the request ran out is reported as too late", async ({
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
  await installTestWallet(page, { privateKeys: [KEY_A] });
  await page.goto(link);
  await page.getByTestId("continue").click();
  await expect(page.getByTestId("problem")).toContainText("ran out before your answer arrived", {
    timeout: PROVING_WAIT_MS,
  });
  await expect(page.getByTestId("done")).toHaveCount(0);
});

test("30. a version 1 answer on the relay shows as an answer that could not be checked", async ({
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
  await expect(page.getByTestId("unchecked-count")).toHaveText("1 answer could not be checked.", {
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
  await expect(page.getByTestId("verifying")).toHaveText("Checking their answer.", {
    timeout: PROVING_WAIT_MS,
  });
  releaseChecker();
  await expect(page.getByTestId("verdict")).toHaveAttribute("data-kind", "signed", {
    timeout: PROVING_WAIT_MS,
  });
  await expect(page.getByTestId("verifying")).toBeEmpty();
});
