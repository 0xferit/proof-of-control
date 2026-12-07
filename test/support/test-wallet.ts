import type { Page } from "@playwright/test";
import { type Address, fromHex, HEX_PREFIX, HEX_RADIX, toPrefixedHex } from "../../src/protocol";
import { PROVIDER_ERROR_CODES } from "../../src/wallet";
import { KEY_A, KEY_B } from "./fixtures";
import { addressOfKey, signPersonalMessage } from "./sign";

const SIGNING_DELAY_MS = 150;
const DEFAULT_CHAIN_ID = 1;
const SHORT_SIGNATURE_BYTES = 40;
const UTF8 = new TextDecoder();

export type TestWalletOptions = {
  privateKeys?: string[];
  chainId?: number;
  rejectSigning?: boolean;
  shortSignature?: boolean;
  locked?: boolean;
  signingDelayMs?: number;
};

export type TestWallet = {
  addresses: Address[];
  /** Wallet methods the page has called so far, in order. */
  calls(): string[];
};

type InjectedConfig = {
  addresses: string[];
  chainIdHex: string;
  rejectSigning: boolean;
  locked: boolean;
  delayMs: number;
  errorCodes: typeof PROVIDER_ERROR_CODES;
};

/**
 * Makes a real EIP-1193 provider appear on the page through EIP-6963. It signs with a local key
 * in Node, so the page under test runs its real code against real signatures.
 */
export async function installTestWallet(
  page: Page,
  options: TestWalletOptions = {},
): Promise<TestWallet> {
  const keys = options.privateKeys ?? [KEY_A, KEY_B];
  const addresses = keys.map(addressOfKey);
  const calls: string[] = [];

  await page.exposeFunction("__walletLog", (method: string) => {
    calls.push(method);
  });
  await page.exposeFunction("__walletSign", (index: number, messageHex: string): string => {
    const key = keys[index];
    const bytes = fromHex(messageHex);
    if (key === undefined || bytes === null) {
      throw new Error("test wallet cannot sign this");
    }
    const signature = signPersonalMessage(key, UTF8.decode(bytes));
    const delivered = options.shortSignature
      ? signature.slice(0, SHORT_SIGNATURE_BYTES)
      : signature;
    return toPrefixedHex(delivered);
  });

  const config: InjectedConfig = {
    addresses,
    chainIdHex: `${HEX_PREFIX}${(options.chainId ?? DEFAULT_CHAIN_ID).toString(HEX_RADIX)}`,
    rejectSigning: options.rejectSigning ?? false,
    locked: options.locked ?? false,
    delayMs: options.signingDelayMs ?? SIGNING_DELAY_MS,
    errorCodes: PROVIDER_ERROR_CODES,
  };
  await page.addInitScript((injected: InjectedConfig) => {
    const w = window as unknown as Record<string, (...args: unknown[]) => Promise<unknown>>;
    let active = 0;
    let connected = false;
    const accountList = () => (connected ? [injected.addresses[active]] : []);
    const provider = {
      async request({ method, params }: { method: string; params?: unknown[] }) {
        await w.__walletLog?.(method);
        switch (method) {
          case "eth_requestAccounts":
            if (injected.locked) return [];
            connected = true;
            return accountList();
          case "eth_accounts":
            return accountList();
          case "eth_chainId":
            return injected.chainIdHex;
          case "wallet_requestPermissions":
            active = (active + 1) % injected.addresses.length;
            connected = true;
            return [{ parentCapability: "eth_accounts" }];
          case "wallet_revokePermissions":
            connected = false;
            return null;
          case "personal_sign": {
            if (injected.rejectSigning) {
              throw {
                code: injected.errorCodes.userRejected,
                message: "User rejected the request.",
              };
            }
            const opened = new Promise((resolve) => setTimeout(resolve, injected.delayMs));
            document.documentElement.dataset.walletSigning = "pending";
            await opened;
            document.documentElement.dataset.walletSigning = "done";
            const [messageHex, account] = params ?? [];
            const current = injected.addresses[active] ?? "";
            if (typeof account !== "string" || account.toLowerCase() !== current.toLowerCase()) {
              throw { code: injected.errorCodes.unauthorized, message: "Unauthorized." };
            }
            return w.__walletSign?.(active, messageHex);
          }
          default:
            throw {
              code: injected.errorCodes.methodNotFound,
              message: `${method} is not supported`,
            };
        }
      },
    };
    const info = {
      uuid: "00000000-0000-4000-8000-000000000001",
      name: "Test Wallet",
      icon: "data:image/svg+xml;base64,PHN2Zy8+",
      rdns: "example.test.wallet",
    };
    window.addEventListener("eip6963:requestProvider", () => {
      window.dispatchEvent(
        new CustomEvent("eip6963:announceProvider", { detail: Object.freeze({ info, provider }) }),
      );
    });
  }, config);

  return { addresses, calls: () => [...calls] };
}
