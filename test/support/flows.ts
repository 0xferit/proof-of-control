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

/** How long a page may take to prove or verify a reply, sized for a slow CI runner. */
export const ZK_WAIT_MS = 30_000;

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
  if (link === undefined) throw new Error("no prover link on the waiting page");
  return link;
}

export async function proverPage(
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

export type ReplyFile = { name: string; buffer: Buffer };

/** Waits for the prover page's handoff and downloads the reply file it offers. */
export async function downloadReplyFile(page: Page): Promise<ReplyFile> {
  const downloading = page.waitForEvent("download");
  await page.getByTestId("reply-file").click();
  const download = await downloading;
  return { name: download.suggestedFilename(), buffer: await readFile(await download.path()) };
}

/** Clicks Continue on the prover page and downloads the reply file of the handoff. */
export async function signAndDownload(page: Page): Promise<ReplyFile> {
  await page.getByTestId("continue").click();
  return downloadReplyFile(page);
}

/** Gives the waiting page a reply file through its file picker. */
export async function chooseReplyFile(page: Page, file: ReplyFile): Promise<void> {
  await page.getByTestId("reply-file-input").setInputFiles({
    name: file.name,
    mimeType: OCTET_STREAM_MEDIA_TYPE,
    buffer: file.buffer,
  });
}

/** Drops a reply file on the waiting page's drop zone, as a person dragging it there would. */
export async function dropReplyFile(page: Page, file: ReplyFile): Promise<void> {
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
