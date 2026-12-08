import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, type Page, test } from "@playwright/test";
import { LOCAL_ABOUT_PATH } from "../../src/local/about";
import { isRelayPath } from "../../src/local/server";
import { LOCAL_FILE, LOCAL_OUT_DIR } from "../../vite.local.config";
import { KEY_A } from "../support/fixtures";
import {
  chooseReplyFile,
  createRequest,
  downloadReplyFile,
  signerPage,
  submitCreateForm,
  ZK_WAIT_MS,
} from "../support/flows";

const ABOUT_URL = `**${LOCAL_ABOUT_PATH}`;

const APP_SHA256 = createHash("sha256")
  .update(readFileSync(join(LOCAL_OUT_DIR, LOCAL_FILE)))
  .digest("hex");

function relayRequests(page: Page): string[] {
  const urls: string[] = [];
  page.on("request", (request) => {
    if (isRelayPath(new URL(request.url()).pathname)) {
      urls.push(request.url());
    }
  });
  return urls;
}

test("a local request is answered over the people's own channel and no page calls the relay", async ({
  browser,
  page,
}) => {
  const requesterCalls = relayRequests(page);
  const link = await createRequest(page);
  await expect(page.getByTestId("share-text")).toContainText(APP_SHA256);
  let signerCalls: string[] = [];
  const signer = await signerPage(browser, link, { privateKeys: [KEY_A] }, (opened) => {
    signerCalls = relayRequests(opened);
  });
  await signer.page.getByTestId("continue").click();
  await expect(signer.page.getByTestId("handoff")).toBeVisible({ timeout: ZK_WAIT_MS });
  const file = await downloadReplyFile(signer.page);
  await expect(signer.page.getByTestId("receipt")).toContainText(
    `file of ${file.buffer.length.toLocaleString("en")} bytes`,
  );
  await chooseReplyFile(page, file);
  await expect(page.getByTestId("verdict")).toHaveAttribute("data-kind", "signed", {
    timeout: ZK_WAIT_MS,
  });
  expect([...requesterCalls, ...signerCalls]).toEqual([]);
});

const UNUSABLE_ABOUT_RESPONSES = [
  {
    name: "a missing about path",
    response: { status: 404, json: { version: "1", sha256: APP_SHA256 } },
  },
  { name: "an empty hash", response: { json: { version: "1", sha256: "" } } },
  { name: "a version that is not text", response: { json: { version: 1, sha256: APP_SHA256 } } },
];

for (const { name, response } of UNUSABLE_ABOUT_RESPONSES) {
  test(`a local request still shares its link, without a hash, after ${name}`, async ({ page }) => {
    await page.route(ABOUT_URL, (route) => route.fulfill(response));
    await createRequest(page);
    await expect(page.getByTestId("share-text")).not.toContainText("SHA-256");
  });
}

const STALE_RENDER_GRACE_MS = 500;

async function holdFirstAboutReply(page: Page): Promise<() => Promise<void>> {
  let release = (): void => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  let aboutRequests = 0;
  await page.route(ABOUT_URL, async (route) => {
    aboutRequests += 1;
    if (aboutRequests === 1) {
      await held;
    }
    await route.continue();
  });
  return async () => {
    const arrived = page.waitForResponse(ABOUT_URL);
    release();
    await arrived;
    await page.waitForTimeout(STALE_RENDER_GRACE_MS);
  };
}

async function startRequest(page: Page): Promise<void> {
  const aboutAsked = page.waitForRequest(ABOUT_URL);
  await submitCreateForm(page, { wallet: null });
  await aboutAsked;
}

test("going back while the app's hash is still loading keeps the create page", async ({ page }) => {
  const release = await holdFirstAboutReply(page);
  await startRequest(page);
  await page.goBack();
  await expect(page.locator("#name")).toBeVisible();
  await release();
  await expect(page.getByTestId("share-text")).toHaveCount(0);
  await expect(page.locator("#name")).toBeVisible();
});

test("a late hash from before going back and forward does not redraw the waiting page", async ({
  page,
}) => {
  const release = await holdFirstAboutReply(page);
  await startRequest(page);
  await page.goBack();
  await page.goForward();
  await expect(page.getByTestId("share-text")).toBeVisible();
  const dropZone = page.getByTestId("drop-zone");
  const marker = { name: "data-drawn-before", value: "the late about response" };
  await dropZone.evaluate((zone, { name, value }) => zone.setAttribute(name, value), marker);
  await release();
  await expect(dropZone).toHaveAttribute(marker.name, marker.value);
});

test("the local app explains that it uploads nothing", async ({ page }) => {
  await page.goto("/");
  await page.getByTestId("how-open").click();
  await page.getByTestId("how").locator("summary").click();
  await expect(page.getByTestId("how")).toContainText("The app uploads nothing");
  await expect(page.getByTestId("how").locator("svg")).toContainText("a file");
  await expect(page.getByTestId("how")).not.toContainText("relay");
});
