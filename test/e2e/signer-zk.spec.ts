import { devices, expect, test } from "@playwright/test";
import {
  compactSignature,
  createChallenge,
  encodeLink,
  fromHex,
  type LifetimeCode,
  MILLISECONDS_PER_SECOND,
  messageToSign,
  openAnswer,
  SIGNATURE_BYTES,
} from "../../src/protocol";
import { mailboxPath } from "../../src/relay/contract";
import { ROUTES, withFragment } from "../../src/ui/routes";
import { KEY_A } from "../support/fixtures";
import {
  createRequest,
  lowMemoryBrowser,
  NAME,
  signerPage,
  WASM_REQUESTS,
  ZK_WAIT_MS,
} from "../support/flows";
import { addressOfKey, signPersonalMessage, uncompressedPublicKey } from "../support/sign";
import { RELAY_SITE } from "../support/site";
import { installTestWallet } from "../support/test-wallet";

const LIFETIME: LifetimeCode = 2;
const { defaultBrowserType: _, ...IPHONE } = devices["iPhone 13"];

function newRequest() {
  const { challenge, secret } = createChallenge(
    { name: NAME, reason: "Before a payment", expected: addressOfKey(KEY_A), lifetime: LIFETIME },
    Math.floor(Date.now() / MILLISECONDS_PER_SECOND),
  );
  const link = `${RELAY_SITE.origin}${withFragment(ROUTES.sign, encodeLink({ type: "challenge", challenge }))}`;
  return { challenge, secret, link };
}

function contains(haystack: Uint8Array, needle: Uint8Array): boolean {
  return Buffer.from(haystack).includes(Buffer.from(needle));
}

test("a phone signer is sent to a computer before any wallet prompt", async ({ browser }) => {
  const { link } = newRequest();
  const page = await (await browser.newContext(IPHONE)).newPage();
  const wallet = await installTestWallet(page, { privateKeys: [KEY_A] });
  await page.goto(link);
  await expect(page.getByTestId("use-computer")).toBeVisible();
  await expect(page.getByTestId("continue")).toHaveCount(0);
  expect(wallet.calls()).toEqual([]);
});

test("the intro shows the key privacy warning", async ({ browser }) => {
  const { link } = newRequest();
  const signer = await signerPage(browser, link, { privateKeys: [KEY_A] });
  await expect(signer.page.getByTestId("key-privacy")).toBeVisible();
});

test("when the module cannot load, the signer gets the error and a notice option and no answer carries a signature", async ({
  browser,
}) => {
  const { challenge, secret, link } = newRequest();
  const signer = await signerPage(browser, link, { privateKeys: [KEY_A] }, (page) => {
    void page.route(WASM_REQUESTS, (route) => route.abort());
  });
  const posted: Buffer[] = [];
  signer.page.on("request", (request) => {
    if (request.method() === "POST") posted.push(request.postDataBuffer() ?? Buffer.alloc(0));
  });
  await signer.page.getByTestId("continue").click();
  await expect(signer.page.getByTestId("problem")).toContainText("could not prepare");
  await expect(signer.page.getByTestId("answer-file")).toHaveCount(0);
  expect(posted).toEqual([]);
  await signer.page.getByTestId("let-know").click();
  await expect(signer.page.getByTestId("done")).toBeVisible();
  expect(posted).toHaveLength(1);
  const opened = await openAnswer(new Uint8Array(posted[0] ?? []), challenge, secret);
  expect(opened.ok && opened.value.kind).toBe("notice");
});

test("the relayed answer carries a proof and not the signature", async ({ browser }) => {
  const { challenge, secret, link } = newRequest();
  const signer = await signerPage(browser, link, { privateKeys: [KEY_A] });
  const posting = signer.page.waitForRequest(
    (request) =>
      request.method() === "POST" &&
      new URL(request.url()).pathname ===
        mailboxPath(Buffer.from(challenge.requestId).toString("hex")),
    { timeout: ZK_WAIT_MS },
  );
  await signer.page.getByTestId("continue").click();
  const sealed = new Uint8Array((await posting).postDataBuffer() ?? []);
  const opened = await openAnswer(sealed, challenge, secret);
  if (!opened.ok || opened.value.kind !== "proof") throw new Error("the answer is not a proof");
  const { address, chainId, proof } = opened.value;
  const text = messageToSign(challenge, { address, chainId }, RELAY_SITE);
  const signature = signPersonalMessage(KEY_A, text);
  const publicKey = uncompressedPublicKey(fromHex(KEY_A) ?? new Uint8Array());
  expect(proof.length).toBeGreaterThan(SIGNATURE_BYTES);
  expect(contains(proof, compactSignature(signature))).toBe(false);
  expect(contains(proof, publicKey)).toBe(false);
  const receipt = signer.page.getByTestId("receipt");
  await expect(receipt).toContainText(`${sealed.length.toLocaleString("en")} bytes`);
  await expect(receipt).toContainText("None is in it");
});

test("a waiting page that cannot load the checker says so for a relayed proof", async ({
  browser,
  page,
}) => {
  await page.route(WASM_REQUESTS, (route) => route.abort());
  const link = await createRequest(page);
  const signer = await signerPage(browser, link, { privateKeys: [KEY_A] });
  await signer.page.getByTestId("continue").click();
  await expect(signer.page.getByTestId("done")).toBeVisible({ timeout: ZK_WAIT_MS });
  await expect(page.getByTestId("checker-problem")).toContainText(
    "could not load or run the checker",
    {
      timeout: ZK_WAIT_MS,
    },
  );
  await expect(page.getByTestId("verdict")).toHaveCount(0);
});

test("the no-wallet page sends the signer to another browser on a computer, not to a phone", async ({
  browser,
}) => {
  const { link } = newRequest();
  const signer = await signerPage(browser, link, { privateKeys: [KEY_A] });
  await signer.page.getByRole("button", { name: "I don't have my wallet on this device" }).click();
  await expect(signer.page.getByTestId("reach")).toContainText(
    "open it in a browser on a computer",
  );
});

test("a checker that runs out of memory verifying a relayed proof says so", async ({
  browser,
  playwright,
  baseURL,
}) => {
  const lowMemory = await lowMemoryBrowser(playwright.chromium);
  try {
    const page = await (await lowMemory.newContext({ baseURL })).newPage();
    const link = await createRequest(page);
    const signer = await signerPage(browser, link, { privateKeys: [KEY_A] });
    await signer.page.getByTestId("continue").click();
    await expect(signer.page.getByTestId("done")).toBeVisible({ timeout: ZK_WAIT_MS });
    await expect(page.getByTestId("checker-problem")).toContainText(
      "could not load or run the checker",
      { timeout: ZK_WAIT_MS },
    );
    await expect(page.getByTestId("verdict")).toHaveCount(0);
  } finally {
    await lowMemory.close();
  }
});
