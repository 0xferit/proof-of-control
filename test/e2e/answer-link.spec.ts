import { type Browser, expect, type Page, test } from "@playwright/test";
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
  toHex,
} from "../../src/protocol";
import { ROUTES, withFragment } from "../../src/ui/routes";
import { REQUEST_KEY_PREFIX } from "../../src/ui/store";
import { KEY_A, KEY_B } from "../support/fixtures";
import { addressOfKey, signPersonalMessage } from "../support/sign";
import { SITE } from "../support/site";
import { installTestWallet, type TestWalletOptions } from "../support/test-wallet";

const ADDRESS_A = addressOfKey(KEY_A);
const ADDRESS_B = addressOfKey(KEY_B);
const CHAIN_ID = 1;
const FIXED_NOW_MS = Date.UTC(2026, 11, 7, 12, 0, 0);
const WALLET_OPEN_MS = 60_000;
const NAME = "Alice's Bakery";

type RequestOptions = { wallet?: Address | null; lifetime?: string };

async function createRequest(page: Page, options: RequestOptions = {}): Promise<string> {
  await page.goto("/");
  await page.locator("#name").fill(NAME);
  await page.locator("#reason").fill("Before a payment");
  if (options.wallet === null) {
    await page.locator("#unknown-wallet").check();
  } else {
    await page.locator("#wallet").fill(options.wallet ?? ADDRESS_A);
  }
  if (options.lifetime) {
    await page.locator("#lifetime").selectOption(options.lifetime);
  }
  await page.getByRole("button", { name: "Create link" }).click();
  const shareText = (await page.getByTestId("share-text").textContent()) ?? "";
  const link = /Open: (\S+)/.exec(shareText)?.[1];
  if (link === undefined) throw new Error("no signer link on the waiting page");
  return link;
}

async function signerPage(
  browser: Browser,
  link: string,
  wallet?: TestWalletOptions,
): Promise<{ page: Page; calls: () => string[] }> {
  const page = await (await browser.newContext()).newPage();
  const installed = wallet === undefined ? null : await installTestWallet(page, wallet);
  await page.goto(link);
  return { page, calls: () => installed?.calls() ?? [] };
}

async function signAndReadAnswer(page: Page): Promise<string> {
  await page.getByTestId("continue").click();
  return (await page.getByTestId("answer-link").textContent()) ?? "";
}

async function pasteAnswer(page: Page, answerLink: string): Promise<void> {
  await page.locator("#answer").fill(answerLink);
  await page.getByTestId("check-answer").click();
}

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

async function craftedAnswerLink(
  challenge: Challenge,
  key: string,
  signedText?: string,
): Promise<string> {
  const address = addressOfKey(key);
  const text = signedText ?? messageToSign(challenge, { address, chainId: CHAIN_ID }, SITE);
  const sealed = await sealAnswer(challenge, {
    kind: "proof",
    namespace: PROOF_NAMESPACE,
    chainId: CHAIN_ID,
    address,
    signature: signPersonalMessage(key, text),
  });
  return `${SITE.origin}${withFragment(ROUTES.answer, encodeLink({ type: "answer", requestId: challenge.requestId, envelope: sealed }))}`;
}

test("1. the create page previews the wallet text and makes a link with a QR code", async ({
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
  await expect(page.getByTestId("qr").locator("svg")).toBeVisible();
});

test("2. the signer page names the site, marks the name unchecked and shows the wallet", async ({
  browser,
  page,
}) => {
  const link = await createRequest(page);
  const signer = await signerPage(browser, link, {});
  await expect(signer.page.getByTestId("host")).toHaveText(SITE.host);
  await expect(signer.page.getByTestId("their-message")).toContainText("(not checked by us)");
  await expect(signer.page.locator(".address")).toHaveAttribute("data-address", ADDRESS_A);
  await expect(signer.page.getByTestId("continue")).toBeVisible();
});

test("3. a named wallet signs and the requester sees the full address and a check mark", async ({
  browser,
  page,
}) => {
  const link = await createRequest(page);
  const signer = await signerPage(browser, link, { privateKeys: [KEY_A] });
  const answer = await signAndReadAnswer(signer.page);
  await pasteAnswer(page, answer);
  const verdict = page.getByTestId("verdict");
  await expect(verdict).toHaveAttribute("data-kind", "signed");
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
  await pasteAnswer(page, await signAndReadAnswer(signer.page));
  const verdict = page.getByTestId("verdict");
  await expect(verdict).toHaveAttribute("data-kind", "answered");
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
  await pasteAnswer(page, await craftedAnswerLink(request.challenge, KEY_B));
  const verdict = page.getByTestId("verdict");
  await expect(verdict).toHaveAttribute("data-kind", "other-wallet");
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
  await expect(signer.page.getByTestId("answer-link")).toBeVisible();
  expect(signer.calls()).toContain("wallet_requestPermissions");

  const second = await signerPage(browser, link, { privateKeys: [KEY_A] });
  await second.page.getByTestId("continue").dblclick();
  await expect(second.page.getByTestId("answer-link")).toBeVisible();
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
  const note = (await signer.page.getByTestId("answer-link").textContent()) ?? "";
  await pasteAnswer(page, note);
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

test("14. an answer link opened on a device that made no such request says where to open it", async ({
  browser,
}) => {
  const request = await craftedRequest();
  const answer = await craftedAnswerLink(request.challenge, KEY_A);
  const stranger = await (await browser.newContext()).newPage();
  await stranger.goto(answer);
  await expect(stranger.getByTestId("open-elsewhere")).toBeVisible();
  await expect(stranger.getByTestId("verdict")).toHaveCount(0);
});

test("15. a damaged answer link on the answer page says so", async ({ page }) => {
  await page.goto(`${ROUTES.answer}#3mJr7AoUXx2Wqd2sQ5r8c1Vv9ZkTt6pH`);
  await expect(page.getByRole("alert")).toContainText("This link is damaged");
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

test("19. an answer link opened on the device that made the request shows the verdict", async ({
  browser,
  page,
}) => {
  const link = await createRequest(page);
  const signer = await signerPage(browser, link, { privateKeys: [KEY_A] });
  const answer = await signAndReadAnswer(signer.page);
  await page.goto(answer);
  const verdict = page.getByTestId("verdict");
  await expect(verdict).toHaveAttribute("data-kind", "signed");
  await expect(verdict.locator(".address")).toHaveAttribute("data-address", ADDRESS_A);
});

test("20. a bad answer pasted after a good one does not replace the saved result", async ({
  page,
}) => {
  const request = await craftedRequest();
  await page.goto(withFragment(ROUTES.request, request.privateCode));
  await page.getByRole("button", { name: "Yes" }).click();
  await pasteAnswer(page, await craftedAnswerLink(request.challenge, KEY_A));
  await expect(page.getByTestId("verdict")).toHaveAttribute("data-kind", "signed");
  await pasteAnswer(
    page,
    await craftedAnswerLink(request.challenge, KEY_A, "a different text that was signed"),
  );
  await expect(page.getByTestId("unchecked-count")).not.toBeEmpty();
  await page.reload();
  await expect(page.getByTestId("verdict")).toHaveAttribute("data-kind", "signed");
});

test("21. opening a bad answer link directly does not replace the saved result", async ({
  page,
}) => {
  const request = await craftedRequest();
  await page.goto(withFragment(ROUTES.request, request.privateCode));
  await page.getByRole("button", { name: "Yes" }).click();
  await pasteAnswer(page, await craftedAnswerLink(request.challenge, KEY_A));
  await expect(page.getByTestId("verdict")).toHaveAttribute("data-kind", "signed");
  await page.goto(
    await craftedAnswerLink(request.challenge, KEY_A, "a different text that was signed"),
  );
  await expect(page.getByTestId("verdict")).toHaveAttribute("data-kind", "unchecked");
  await page.goto(withFragment(ROUTES.request, toHex(request.challenge.requestId)));
  await expect(page.getByTestId("verdict")).toHaveAttribute("data-kind", "signed");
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
  await expect(page.getByTestId("answer-link")).toHaveCount(0);
});
