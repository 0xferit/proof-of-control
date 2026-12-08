import { expect, test } from "@playwright/test";
import {
  type Address,
  type Challenge,
  CLOCK_TOLERANCE_SECONDS,
  createChallenge,
  encodeLink,
  LIFETIME_SECONDS,
  type LifetimeCode,
  MILLISECONDS_PER_SECOND,
  messageToSign,
  PROOF_NAMESPACE,
  REQUEST_ID_HEX_CHARS,
  SECONDS_PER_HOUR,
  sealAnswer,
} from "../../src/protocol";
import { answerFileName, encodeAnswerFile } from "../../src/protocol/answer-file";
import { ROUTES, withFragment } from "../../src/ui/routes";
import { REQUEST_KEY_PREFIX } from "../../src/ui/store";
import { KEY_A, KEY_B } from "../support/fixtures";
import {
  type AnswerFile,
  chooseAnswerFile,
  createRequest,
  downloadAnswerFile,
  lowMemoryBrowser,
  NAME,
  signAndDownload,
  signerPage,
  WASM_REQUESTS,
  ZK_WAIT_MS,
} from "../support/flows";
import { proofOf } from "../support/proofs";
import { addressOfKey } from "../support/sign";
import { SITE } from "../support/site";
import { installTestWallet } from "../support/test-wallet";

const ADDRESS_A = addressOfKey(KEY_A);
const ADDRESS_B = addressOfKey(KEY_B);
const CHAIN_ID = 1;
const FIXED_NOW_MS = Date.UTC(2026, 11, 7, 12, 0, 0);
const WALLET_OPEN_MS = 60_000;

async function craftedRequest(
  options: { expected?: Address | null; createdAt?: number; lifetime?: LifetimeCode } = {},
): Promise<{ challenge: Challenge; secret: Uint8Array; privateCode: string; signerLink: string }> {
  const created = createChallenge(
    {
      name: NAME,
      reason: "Before a payment",
      expected: options.expected === undefined ? ADDRESS_A : options.expected,
      lifetime: options.lifetime ?? 2,
    },
    options.createdAt ?? Math.floor(Date.now() / MILLISECONDS_PER_SECOND),
  );
  return {
    ...created,
    privateCode: encodeLink({ type: "private", ...created }),
    signerLink: `${SITE.origin}${withFragment(ROUTES.sign, encodeLink({ type: "challenge", challenge: created.challenge }))}`,
  };
}

async function craftedAnswerFile(
  challenge: Challenge,
  key: string,
  signedText?: string,
): Promise<AnswerFile> {
  const address = addressOfKey(key);
  const text = signedText ?? messageToSign(challenge, { address, chainId: CHAIN_ID }, SITE);
  const sealed = await sealAnswer(challenge, {
    kind: "proof",
    namespace: PROOF_NAMESPACE,
    chainId: CHAIN_ID,
    address,
    proof: await proofOf(key, text),
  });
  return {
    name: answerFileName(challenge.requestId),
    buffer: Buffer.from(encodeAnswerFile(challenge.requestId, sealed)),
  };
}

test("1. the create page previews the wallet text and makes a link with no QR code", async ({
  page,
}) => {
  await page.goto("/");
  await page.locator("#name").fill(NAME);
  await page.locator("#reason").fill("Before a payment");
  await page.locator("#wallet").fill(ADDRESS_A);
  const preview = page.getByTestId("preview");
  await expect(preview).toContainText("wants you to sign in with your Ethereum account");
  await expect(preview).toContainText(`Proof of wallet control for ${NAME}`);
  await page.getByRole("button", { name: "Create link" }).click();
  await expect(page.getByTestId("share-text")).toContainText(
    `${NAME} asks you to prove you control a wallet`,
  );
  await expect(page.locator("svg")).toHaveCount(0);
});

test("2. the signer page names the site, marks the name unchecked and shows the wallet", async ({
  browser,
  page,
}) => {
  const link = await createRequest(page);
  const signer = await signerPage(browser, link, {});
  await expect(signer.page.getByTestId("host")).toHaveText(SITE.host);
  await expect(signer.page.getByTestId("their-message")).toContainText("not checked by us");
  await expect(signer.page.locator(".address")).toHaveAttribute("data-address", ADDRESS_A);
  await expect(signer.page.getByTestId("continue")).toBeVisible();
});

test("3. a named wallet signs and the requester sees the full address and a check mark", async ({
  browser,
  page,
}) => {
  const link = await createRequest(page);
  const signer = await signerPage(browser, link, { privateKeys: [KEY_A] });
  await chooseAnswerFile(page, await signAndDownload(signer.page));
  const verdict = page.getByTestId("verdict");
  await expect(verdict).toHaveAttribute("data-kind", "signed", { timeout: ZK_WAIT_MS });
  await expect(verdict.locator(".address")).toHaveAttribute("data-address", ADDRESS_A);
  await expect(verdict.getByRole("heading")).toContainText("Signed by the wallet you asked about");
  await expect(verdict.locator("svg.check")).toBeVisible();
});

test("4. open mode never shows a check mark, and the compare box catches a look-alike", async ({
  browser,
  page,
}) => {
  const link = await createRequest(page, { wallet: null });
  const signer = await signerPage(browser, link, { privateKeys: [KEY_B] });
  await chooseAnswerFile(page, await signAndDownload(signer.page));
  const verdict = page.getByTestId("verdict");
  await expect(verdict).toHaveAttribute("data-kind", "answered", { timeout: ZK_WAIT_MS });
  await expect(verdict).toContainText("They answered with this wallet");
  await expect(verdict.locator("svg.check")).toHaveCount(0);
  const lookAlike = `0x${ADDRESS_B.slice(2, 5).toLowerCase()}${"1".repeat(37)}`;
  await page.locator("#compare").fill(lookAlike);
  await expect(page.getByTestId("compare-outcome")).toContainText("Different wallet.");
  await expect(page.getByTestId("compare-outcome")).toContainText(
    "looks like the one you asked about",
  );
  await page.locator("#compare").fill(ADDRESS_B.toLowerCase());
  await expect(page.getByTestId("compare-outcome")).toContainText("Same wallet.");
});

test("5. a proof from a different wallet shows both addresses and the look-alike warning", async ({
  page,
}) => {
  const lookAlike = `0x${ADDRESS_B.slice(2, 5).toLowerCase()}${"1".repeat(37)}` as Address;
  const request = await craftedRequest({ expected: lookAlike });
  await page.goto(withFragment(ROUTES.request, request.privateCode));
  await page.getByRole("button", { name: "Yes" }).click();
  await chooseAnswerFile(page, await craftedAnswerFile(request.challenge, KEY_B));
  const verdict = page.getByTestId("verdict");
  await expect(verdict).toHaveAttribute("data-kind", "other-wallet", { timeout: ZK_WAIT_MS });
  await expect(verdict.locator(".address")).toHaveCount(2);
  await expect(verdict).toContainText(
    "looks like the one you asked about but is a different wallet",
  );
});

test("6. the wrong account shows the mismatch, can be switched, and a double tap signs once", async ({
  browser,
  page,
}) => {
  const link = await createRequest(page);
  const signer = await signerPage(browser, link, { privateKeys: [KEY_B, KEY_A] });
  await signer.page.getByTestId("continue").click();
  await expect(signer.page.getByTestId("choose-account")).toBeVisible();
  await expect(signer.page.locator(".address")).toHaveCount(2);
  await signer.page.getByTestId("choose-account").click();
  await expect(signer.page.getByTestId("answer-file")).toBeVisible({ timeout: ZK_WAIT_MS });
  expect(signer.calls()).toContain("wallet_requestPermissions");

  const second = await signerPage(browser, link, { privateKeys: [KEY_A] });
  await second.page.getByTestId("continue").dblclick();
  await expect(second.page.getByTestId("answer-file")).toBeVisible({ timeout: ZK_WAIT_MS });
  expect(second.calls().filter((method) => method === "personal_sign")).toHaveLength(1);
});

test("7. refusing in the wallet says nothing was signed", async ({ browser, page }) => {
  const link = await createRequest(page);
  const signer = await signerPage(browser, link, { rejectSigning: true });
  await signer.page.getByTestId("continue").click();
  await expect(signer.page.getByTestId("problem")).toHaveText("You said no. Nothing was signed.");
});

test("8. an expired link and a future dated link each ask for a new link", async ({ page }) => {
  const now = Math.floor(Date.now() / MILLISECONDS_PER_SECOND);
  const expired = await craftedRequest({ createdAt: now - 3 * SECONDS_PER_HOUR, lifetime: 1 });
  await page.goto(expired.signerLink);
  await expect(page.getByTestId("expired")).toContainText("This request has run out");
  const future = await craftedRequest({ createdAt: now + SECONDS_PER_HOUR });
  await page.goto(future.signerLink);
  await expect(page.getByTestId("future")).toContainText("dated in the future");
});

test("9. a damaged link says so plainly", async ({ page }) => {
  await page.goto("/sign#3mJr7AoUXx2Wqd2sQ5r8c1Vv9ZkTt6pH");
  await expect(page.getByRole("alert")).toContainText("This link is damaged");
});

test("10. a private link asks before trusting it, and a blocked store shows the save step", async ({
  browser,
  page,
}) => {
  const request = await craftedRequest();
  await page.goto(withFragment(ROUTES.request, request.privateCode));
  await expect(page.locator("main")).toContainText("Did you make this request?");
  await page.getByRole("button", { name: "Yes" }).click();
  await expect(page.getByTestId("share-text")).toContainText(NAME);
  await page.reload();
  await expect(page.getByTestId("share-text")).toContainText(NAME);

  const blocked = await (await browser.newContext()).newPage();
  await blocked.addInitScript(() => {
    Object.defineProperty(window, "localStorage", {
      get() {
        throw new DOMException("blocked", "SecurityError");
      },
    });
  });
  await blocked.goto(withFragment(ROUTES.request, request.privateCode));
  await blocked.getByRole("button", { name: "Yes" }).click();
  await expect(blocked.getByText("This browser cannot keep your request")).toBeVisible();
});

test("11. a smart wallet is explained and the signer can send a note with no address", async ({
  browser,
  page,
}) => {
  const link = await createRequest(page);
  const signer = await signerPage(browser, link, { shortSignature: true });
  await signer.page.getByTestId("continue").click();
  await expect(signer.page.getByTestId("problem")).toContainText("cannot be checked here yet");
  await signer.page.getByTestId("let-know").click();
  await chooseAnswerFile(page, await downloadAnswerFile(signer.page));
  await expect(page.getByTestId("verdict")).toContainText(
    "their wallet cannot be checked here yet",
  );
});

test("12. with no wallet on the device the signer is told where to open the link", async ({
  browser,
  page,
}) => {
  const link = await createRequest(page);
  const signer = await signerPage(browser, link);
  await signer.page.getByTestId("continue").click();
  await expect(signer.page.getByTestId("reach")).toBeVisible();
});

test("13. pages load with no console errors, no inline script and strict headers", async ({
  page,
}) => {
  const problems: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") problems.push(message.text());
  });
  page.on("pageerror", (error) => problems.push(error.message));
  const response = await page.goto("/");
  expect(response?.headers()["content-security-policy"]).toContain("default-src 'none'");
  expect(response?.headers()["cross-origin-opener-policy"]).toBe("same-origin");
  await page.goto("/sign#bad");
  await page.goto("/");
  expect(await page.evaluate(() => document.querySelectorAll("script:not([src])").length)).toBe(0);
  expect(problems).toEqual([]);
});

test("16. declining a private link leaves the request unopened and unsaved", async ({ page }) => {
  const request = await craftedRequest();
  await page.goto(withFragment(ROUTES.request, request.privateCode));
  await page.getByRole("button", { name: "No, someone sent it to me" }).click();
  await expect(page.locator("main")).toContainText("Then this result is not for you.");
  await expect(page.getByTestId("share-text")).toHaveCount(0);
  const savedRequests = await page.evaluate(
    (prefix) => Object.keys(localStorage).filter((key) => key.startsWith(prefix)),
    REQUEST_KEY_PREFIX,
  );
  expect(savedRequests).toEqual([]);
});

test("17. submitting the form with nothing filled in shows what is missing and creates no request", async ({
  page,
}) => {
  await page.goto(ROUTES.create);
  await page.getByRole("button", { name: "Create link" }).click();
  await expect(page.getByText("This cannot be empty.").first()).toBeVisible();
  await expect(page.getByTestId("share-text")).toHaveCount(0);
  expect(new URL(page.url()).pathname).toBe(ROUTES.create);
  const savedRequests = await page.evaluate(
    (prefix) => Object.keys(localStorage).filter((key) => key.startsWith(prefix)),
    REQUEST_KEY_PREFIX,
  );
  expect(savedRequests).toEqual([]);
});

test("18. a request id this device never stored says it cannot find the request", async ({
  page,
}) => {
  await page.goto(withFragment(ROUTES.request, "0".repeat(REQUEST_ID_HEX_CHARS)));
  await expect(page.locator("main")).toContainText("cannot find");
  await expect(page.getByTestId("share-text")).toHaveCount(0);
});

test("20. a bad answer file given after a good one does not replace the saved result", async ({
  page,
}) => {
  const request = await craftedRequest();
  await page.goto(withFragment(ROUTES.request, request.privateCode));
  await page.getByRole("button", { name: "Yes" }).click();
  await chooseAnswerFile(page, await craftedAnswerFile(request.challenge, KEY_A));
  await expect(page.getByTestId("verdict")).toHaveAttribute("data-kind", "signed", {
    timeout: ZK_WAIT_MS,
  });
  await chooseAnswerFile(
    page,
    await craftedAnswerFile(request.challenge, KEY_A, "a different text that was signed"),
  );
  await expect(page.getByTestId("unchecked-count")).not.toBeEmpty({ timeout: ZK_WAIT_MS });
  await page.reload();
  await expect(page.getByTestId("verdict")).toHaveAttribute("data-kind", "signed", {
    timeout: ZK_WAIT_MS,
  });
  await expect(page.getByTestId("waiting-status")).toHaveCount(0);
});

test("22. a request that runs out while the wallet is open is not sealed or sent", async ({
  browser,
}) => {
  const openedAt = new Date(FIXED_NOW_MS);
  const request = await craftedRequest({
    createdAt: Math.floor(FIXED_NOW_MS / MILLISECONDS_PER_SECOND) - LIFETIME_SECONDS[1],
    lifetime: 1,
  });
  const page = await (await browser.newContext()).newPage();
  await page.clock.install({ time: openedAt });
  await installTestWallet(page, { privateKeys: [KEY_A], signingDelayMs: WALLET_OPEN_MS });
  await page.goto(request.signerLink);
  await page.getByTestId("continue").click();
  await expect(page.locator("html")).toHaveAttribute("data-wallet-signing", "pending");
  await page.clock.fastForward(WALLET_OPEN_MS + CLOCK_TOLERANCE_SECONDS * MILLISECONDS_PER_SECOND);
  await expect(page.getByTestId("problem")).toContainText("The request ran out");
  await expect(page.getByTestId("answer-file")).toHaveCount(0);
});

test("30. a file for another request is refused with its message", async ({ page }) => {
  const mine = await craftedRequest();
  const theirs = await craftedRequest();
  await page.goto(withFragment(ROUTES.request, mine.privateCode));
  await page.getByRole("button", { name: "Yes" }).click();
  await chooseAnswerFile(page, await craftedAnswerFile(theirs.challenge, KEY_A));
  await expect(page.getByTestId("answer-file-problem")).toHaveText(
    "This reply belongs to a different request.",
  );
  await expect(page.getByTestId("verdict")).toHaveCount(0);
});

test("31. a waiting page that cannot load the checker says so for a proof and still reads a notice", async ({
  page,
}) => {
  const request = await craftedRequest();
  await page.route(WASM_REQUESTS, (route) => route.abort());
  await page.goto(withFragment(ROUTES.request, request.privateCode));
  await page.getByRole("button", { name: "Yes" }).click();
  await chooseAnswerFile(page, await craftedAnswerFile(request.challenge, KEY_A));
  await expect(page.getByTestId("answer-file-problem")).toContainText(
    "could not load or run the checker",
  );
  await expect(page.getByTestId("verdict")).toHaveCount(0);
  const notice = await sealAnswer(request.challenge, { kind: "notice", reason: "cannot-connect" });
  await chooseAnswerFile(page, {
    name: answerFileName(request.challenge.requestId),
    buffer: Buffer.from(encodeAnswerFile(request.challenge.requestId, notice)),
  });
  await expect(page.getByTestId("verdict")).toHaveAttribute("data-kind", "notice");
});

test("32. a checker that runs out of memory verifying a file says so instead of failing silently", async ({
  playwright,
  baseURL,
}) => {
  const request = await craftedRequest();
  const lowMemory = await lowMemoryBrowser(playwright.chromium);
  try {
    const page = await (await lowMemory.newContext({ baseURL })).newPage();
    await page.goto(withFragment(ROUTES.request, request.privateCode));
    await page.getByRole("button", { name: "Yes" }).click();
    await chooseAnswerFile(page, await craftedAnswerFile(request.challenge, KEY_A));
    await expect(page.getByTestId("answer-file-problem")).toContainText(
      "could not load or run the checker",
      { timeout: ZK_WAIT_MS },
    );
    await expect(page.getByTestId("verdict")).toHaveCount(0);
  } finally {
    await lowMemory.close();
  }
});
