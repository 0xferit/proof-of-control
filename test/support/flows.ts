import type { Browser, Page } from "@playwright/test";
import type { Address } from "../../src/protocol";
import { KEY_A } from "./fixtures";
import { addressOfKey } from "./sign";
import { installTestWallet, type TestWalletOptions } from "./test-wallet";

export const NAME = "Alice's Bakery";

const ADDRESS_A = addressOfKey(KEY_A);

export type RequestOptions = { wallet?: Address | null; lifetime?: string };

export async function createRequest(page: Page, options: RequestOptions = {}): Promise<string> {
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

export async function signerPage(
  browser: Browser,
  link: string,
  wallet?: TestWalletOptions,
): Promise<{ page: Page; calls: () => string[] }> {
  const page = await (await browser.newContext()).newPage();
  const installed = wallet === undefined ? null : await installTestWallet(page, wallet);
  await page.goto(link);
  return { page, calls: () => installed?.calls() ?? [] };
}
