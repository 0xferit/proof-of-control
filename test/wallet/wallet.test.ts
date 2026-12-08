import { describe, expect, it } from "vitest";
import {
  detectInAppBrowser,
  discoverWallets,
  type Eip1193Provider,
  isPhoneOrTablet,
  walletRequest,
} from "../../src/wallet";

function providerThrowing(error: unknown): Eip1193Provider {
  return {
    request: async () => {
      throw error;
    },
  };
}

function announcing(
  wallets: { uuid: string; name: string; icon?: string; rdns?: string }[],
  legacy?: Eip1193Provider,
) {
  const target = new EventTarget() as EventTarget & { ethereum?: Eip1193Provider };
  target.ethereum = legacy;
  target.addEventListener("eip6963:requestProvider", () => {
    for (const wallet of wallets) {
      const provider: Eip1193Provider = { request: async () => wallet.name };
      const info = { icon: "", rdns: "test.wallet", ...wallet };
      target.dispatchEvent(
        new CustomEvent("eip6963:announceProvider", { detail: { info, provider } }),
      );
    }
  });
  return target;
}

describe("walletRequest", () => {
  it.each([
    [4001, "rejected"],
    [4100, "unauthorized"],
    [-32601, "unsupported"],
    [4200, "unsupported"],
    [-32002, "other"],
  ])("maps wallet error code %i to %s", async (code, kind) => {
    const result = await walletRequest(providerThrowing({ code, message: "x" }), "eth_accounts");
    expect(result).toEqual({ ok: false, problem: { kind, code } });
  });

  it("maps a plain error with no code to other", async () => {
    const result = await walletRequest(providerThrowing(new Error("boom")), "eth_accounts");
    expect(result).toEqual({ ok: false, problem: { kind: "other" } });
  });

  it("passes the method and params through and returns the value", async () => {
    const seen: unknown[] = [];
    const provider: Eip1193Provider = {
      request: async (args) => {
        seen.push(args);
        return "0x1";
      },
    };
    expect(await walletRequest(provider, "eth_chainId")).toEqual({ ok: true, value: "0x1" });
    await walletRequest(provider, "personal_sign", ["0xab", "0xcd"]);
    expect(seen).toEqual([
      { method: "eth_chainId" },
      { method: "personal_sign", params: ["0xab", "0xcd"] },
    ]);
  });

  it("refuses a method outside the allowlist, at compile time and at run time", async () => {
    const provider: Eip1193Provider = { request: async () => "sent" };
    // @ts-expect-error eth_sendTransaction is not an AllowedMethod
    const attempt = walletRequest(provider, "eth_sendTransaction", []);
    await expect(attempt).rejects.toThrow("not allowed");
  });
});

describe("discoverWallets", () => {
  it("returns every announced wallet once, in order, keeping only inline image icons", async () => {
    const target = announcing([
      { uuid: "a", name: "Alpha", icon: "data:image/svg+xml;base64,AAAA" },
      { uuid: "b", name: "Beta", icon: "https://tracker.example/icon.png" },
      { uuid: "a", name: "Alpha again" },
    ]);
    const wallets = await discoverWallets(target, 5);
    expect(wallets.map((wallet) => [wallet.uuid, wallet.name, wallet.icon])).toEqual([
      ["a", "Alpha", "data:image/svg+xml;base64,AAAA"],
      ["b", "Beta", ""],
    ]);
  });

  it("falls back to window.ethereum when nothing announces, and to nothing otherwise", async () => {
    const legacy: Eip1193Provider = { request: async () => null };
    const withLegacy = await discoverWallets(announcing([], legacy), 5);
    expect(withLegacy).toHaveLength(1);
    expect(withLegacy[0]?.provider).toBe(legacy);
    expect(await discoverWallets(announcing([]), 5)).toEqual([]);
  });
});

describe("detectInAppBrowser", () => {
  it.each([
    ["Mozilla/5.0 (iPhone) AppleWebKit Mobile MetaMaskMobile/7.1", "metamask"],
    ["Mozilla/5.0 (Linux; Android 14) CoinbaseWallet/30.0", "coinbase"],
    ["Mozilla/5.0 (iPhone) Trust/9.1", "trust"],
    ["Mozilla/5.0 (iPhone) Mobile/15E148 Instagram 300.0", "other-app"],
    ["Mozilla/5.0 (Macintosh) AppleWebKit/537.36 Chrome/130.0 Safari/537.36", null],
  ])("reads %s as %s", (userAgent, expected) => {
    expect(detectInAppBrowser(userAgent)).toBe(expected);
  });
});

describe("isPhoneOrTablet", () => {
  const DESKTOP_TOUCH_POINTS = 0;
  const TOUCH_SCREEN_POINTS = 5;
  it.each([
    [
      "an iPhone",
      {
        userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Mobile/15E148",
        maxTouchPoints: TOUCH_SCREEN_POINTS,
      },
      true,
    ],
    [
      "Android Chrome reporting mobile",
      {
        userAgentData: { mobile: true },
        userAgent: "Mozilla/5.0 (Linux; Android 10; K) Chrome/130.0 Mobile Safari/537.36",
        maxTouchPoints: TOUCH_SCREEN_POINTS,
      },
      true,
    ],
    [
      "an iPad that reports itself as a Mac",
      {
        userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Version/18.0 Safari/605.1.15",
        maxTouchPoints: TOUCH_SCREEN_POINTS,
      },
      true,
    ],
    [
      "desktop Chrome",
      {
        userAgentData: { mobile: false },
        userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/130.0 Safari/537.36",
        maxTouchPoints: DESKTOP_TOUCH_POINTS,
      },
      false,
    ],
    [
      "desktop Safari",
      {
        userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Version/18.0 Safari/605.1.15",
        maxTouchPoints: DESKTOP_TOUCH_POINTS,
      },
      false,
    ],
  ])("reads %s correctly", (_, navigatorLike, expected) => {
    expect(isPhoneOrTablet(navigatorLike)).toBe(expected);
  });
});
