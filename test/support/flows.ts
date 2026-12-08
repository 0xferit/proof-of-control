import { readFile } from "node:fs/promises";
import type { Browser, BrowserType, Page } from "@playwright/test";
import { OCTET_STREAM_MEDIA_TYPE } from "../../src/media-types";
import type { Address } from "../../src/protocol";
import { KEY_A } from "./fixtures";
import { addressOfKey } from "./sign";
import { installTestWallet, type TestWalletOptions } from "./test-wallet";

export const NAME = "Alice's Bakery";

/** Every request for a WebAssembly module, for tests that make the module fail to load. */
export const WASM_REQUESTS = /\.wasm$/;

const WASM_PAGE_BYTES = 64 * 1024;
const LOW_MEMORY_BYTES = 100 * 1024 * 1024;

/**
 * A Chromium whose WebAssembly memory stops at LOW_MEMORY_BYTES, below what verifying a proof
 * needs, as on a phone short of memory: the real module loads, then traps while verifying. Close it when done.
 */
export function lowMemoryBrowser(chromium: BrowserType): Promise<Browser> {
  const pages = LOW_MEMORY_BYTES / WASM_PAGE_BYTES;
  return chromium.launch({ args: [`--js-flags=--wasm-max-mem-pages=${pages}`] });
}

/** How long a signer page may take to prove a signature before a test gives up on it. */
export const PROVING_WAIT_MS = 30_000;

const ADDRESS_A = addressOfKey(KEY_A);

export type RequestOptions = { wallet?: Address | null; lifetime?: string };

/** Fills the create form and submits it. */
export async function submitCreateForm(page: Page, options: RequestOptions = {}): Promise<void> {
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
}

export async function createRequest(page: Page, options: RequestOptions = {}): Promise<string> {
  await submitCreateForm(page, options);
  const shareText = (await page.getByTestId("share-text").textContent()) ?? "";
  const link = /Open: (\S+)/.exec(shareText)?.[1];
  if (link === undefined) throw new Error("no signer link on the waiting page");
  return link;
}

export async function signerPage(
  browser: Browser,
  link: string,
  wallet?: TestWalletOptions,
  beforeOpen?: (page: Page) => void,
): Promise<{ page: Page; calls: () => string[] }> {
  const page = await (await browser.newContext()).newPage();
  beforeOpen?.(page);
  const installed = wallet === undefined ? null : await installTestWallet(page, wallet);
  await page.goto(link);
  return { page, calls: () => installed?.calls() ?? [] };
}

export type AnswerFile = { name: string; buffer: Buffer };

/** Waits for the signer page's handoff and downloads the answer file it offers. */
export async function downloadAnswerFile(page: Page): Promise<AnswerFile> {
  const downloading = page.waitForEvent("download");
  await page.getByTestId("answer-file").click();
  const download = await downloading;
  return { name: download.suggestedFilename(), buffer: await readFile(await download.path()) };
}

/** Clicks Continue on the signer page and downloads the answer file of the handoff. */
export async function signAndDownload(page: Page): Promise<AnswerFile> {
  await page.getByTestId("continue").click();
  return downloadAnswerFile(page);
}

/** Gives the waiting page an answer file through its file picker. */
export async function chooseAnswerFile(page: Page, file: AnswerFile): Promise<void> {
  await page.getByTestId("answer-file-input").setInputFiles({
    name: file.name,
    mimeType: OCTET_STREAM_MEDIA_TYPE,
    buffer: file.buffer,
  });
}

/** Drops an answer file on the waiting page's drop zone, as a person dragging it there would. */
export async function dropAnswerFile(page: Page, file: AnswerFile): Promise<void> {
  const transfer = await page.evaluateHandle(
    ({ name, bytes }) => {
      const data = new DataTransfer();
      data.items.add(new File([new Uint8Array(bytes)], name));
      return data;
    },
    { name: file.name, bytes: [...file.buffer] },
  );
  await page.getByTestId("drop-zone").dispatchEvent("drop", { dataTransfer: transfer });
}
