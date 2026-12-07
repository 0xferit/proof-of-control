import { type APIRequestContext, expect, test } from "@playwright/test";
import {
  ANSWER_MAX_BYTES,
  CLOCK_TOLERANCE_SECONDS,
  createChallenge,
  encodeBase58,
  encodeLink,
  KEY_BYTES,
  LIFETIME_SECONDS,
  MAILBOX_MAX_ANSWERS,
  MILLISECONDS_PER_SECOND,
  nowSeconds,
  readToken,
  requestIdOfSecret,
  toHex,
  WRITES_PER_MINUTE,
} from "../../src/protocol";
import {
  API_ROOT,
  CLIENT_ADDRESS_HEADER,
  type GetAnswersResponse,
  mailboxPath,
  NOW_PATH,
  POST_BODY_MAX_BYTES,
  type PostAnswerResponse,
  READ_TOKEN_HEADER,
  RELAY_STATUS,
} from "../../src/relay/contract";
import { ROUTES, withFragment } from "../../src/ui/routes";
import { KEY_A } from "../support/fixtures";
import { createRequest, NAME, signerPage } from "../support/flows";
import { addressOfKey } from "../support/sign";
import { RELAY_SITE } from "../support/site";
import { installTestWallet } from "../support/test-wallet";

const SEALED_SAMPLE_BYTES = 120;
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

function randomSealed(bytes = SEALED_SAMPLE_BYTES): string {
  return encodeBase58(crypto.getRandomValues(new Uint8Array(bytes)));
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
  const post = (data: unknown, headers: Record<string, string> = OWN_ORIGIN) =>
    request.post(mailbox.path, { headers, data });

  expect((await request.get(mailbox.path)).status()).toBe(RELAY_STATUS.forbidden);
  const wrongToken = newMailbox().token;
  const guessed = await request.get(mailbox.path, { headers: { [READ_TOKEN_HEADER]: wrongToken } });
  expect(guessed.status()).toBe(RELAY_STATUS.forbidden);

  const foreign = await post({ sealed }, { Origin: "https://elsewhere.example" });
  expect(foreign.status()).toBe(RELAY_STATUS.forbidden);
  expect((await post({ sealed }, {})).status()).toBe(RELAY_STATUS.forbidden);
  expect((await post("not json")).status()).toBe(RELAY_STATUS.badRequest);
  expect((await post({ sealed: "0OIl" })).status()).toBe(RELAY_STATUS.badRequest);
  expect((await post({ sealed: "" })).status()).toBe(RELAY_STATUS.badRequest);
  expect((await post({ sealed: 7 })).status()).toBe(RELAY_STATUS.badRequest);
  const oversizedAnswer = randomSealed(ANSWER_MAX_BYTES + 1);
  expect((await post({ sealed: oversizedAnswer })).status()).toBe(RELAY_STATUS.tooLarge);
  const oversizedBody = { sealed, padding: "x".repeat(POST_BODY_MAX_BYTES) };
  expect((await post(oversizedBody)).status()).toBe(RELAY_STATUS.tooLarge);
  expect((await listAnswers(request, mailbox)).answers).toEqual([]);

  const stored = await post({ sealed });
  expect(stored.status()).toBe(RELAY_STATUS.created);
  const { receivedAt } = (await stored.json()) as PostAnswerResponse;
  const listed = await listAnswers(request, mailbox);
  expect(listed.answers).toEqual([{ sealed, receivedAt }]);
  expect(listed.now).toBeGreaterThanOrEqual(receivedAt);
});

test("26. an answer is listed once however often it is sent, and a full mailbox refuses more", async ({
  request,
}) => {
  const mailbox = newMailbox();
  const first = randomSealed();
  const sendFirst = () =>
    request.post(mailbox.path, { headers: clientAt(1), data: { sealed: first } });
  const original = (await (await sendFirst()).json()) as PostAnswerResponse;
  const repeated = await sendFirst();
  expect(repeated.status()).toBe(RELAY_STATUS.created);
  expect(((await repeated.json()) as PostAnswerResponse).receivedAt).toBe(original.receivedAt);

  for (let sent = 1; sent < MAILBOX_MAX_ANSWERS; sent += 1) {
    const answer = await request.post(mailbox.path, {
      headers: clientAt(sent + 1),
      data: { sealed: randomSealed() },
    });
    expect(answer.status()).toBe(RELAY_STATUS.created);
  }
  const overflow = await request.post(mailbox.path, {
    headers: clientAt(MAILBOX_MAX_ANSWERS + 1),
    data: { sealed: randomSealed() },
  });
  expect(overflow.status()).toBe(RELAY_STATUS.conflict);
  const listed = await listAnswers(request, mailbox);
  expect(listed.answers).toHaveLength(MAILBOX_MAX_ANSWERS);
  expect(listed.answers[0]?.sealed).toBe(first);
});

test("27. one address is limited per minute without limiting another", async ({ request }) => {
  const mailbox = newMailbox();
  const fromBusyAddress = (sealed: string) =>
    request.post(mailbox.path, { headers: clientAt(1), data: { sealed } });
  for (let sent = 0; sent < WRITES_PER_MINUTE; sent += 1) {
    expect((await fromBusyAddress(randomSealed())).status()).toBe(RELAY_STATUS.created);
  }
  expect((await fromBusyAddress(randomSealed())).status()).toBe(RELAY_STATUS.tooManyRequests);
  const fromOtherAddress = await request.post(mailbox.path, {
    headers: clientAt(2),
    data: { sealed: randomSealed() },
  });
  expect(fromOtherAddress.status()).toBe(RELAY_STATUS.created);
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
});

test("23. an answer reaches the requester without a paste and the signer sees Done", async ({
  browser,
  page,
}) => {
  const link = await createRequest(page);
  const signer = await signerPage(browser, link, { privateKeys: [KEY_A] });
  await signer.page.getByTestId("continue").click();
  await expect(signer.page.getByTestId("done")).toBeVisible();
  await expect(signer.page.getByTestId("answer-link")).toHaveCount(0);
  const verdict = page.getByTestId("verdict");
  await expect(verdict).toHaveAttribute("data-kind", "signed", { timeout: POLL_WAIT_MS });
  await expect(verdict.locator("svg.check")).toBeVisible();
});

test("24. when the relay fails the signer gets the answer link and the pasted link still verifies", async ({
  browser,
  page,
}) => {
  const link = await createRequest(page);
  const signer = await signerPage(browser, link, { privateKeys: [KEY_A] });
  await signer.page.route(`**${API_ROOT}/**`, (route) => route.abort());
  await signer.page.getByTestId("continue").click();
  await expect(signer.page.getByTestId("handoff")).toBeVisible();
  const answerLink = (await signer.page.getByTestId("answer-link").textContent()) ?? "";
  await page.locator("#answer").fill(answerLink);
  await page.getByTestId("check-answer").click();
  await expect(page.getByTestId("verdict")).toHaveAttribute("data-kind", "signed");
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
  await expect(page.getByTestId("problem")).toContainText("ran out before your answer arrived");
  await expect(page.getByTestId("done")).toHaveCount(0);
});
