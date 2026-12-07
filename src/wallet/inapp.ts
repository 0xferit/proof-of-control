export type InAppBrowser = "metamask" | "coinbase" | "trust" | "other-app";

const WALLET_BROWSERS: [InAppBrowser, RegExp][] = [
  ["metamask", /MetaMaskMobile/i],
  ["coinbase", /CoinbaseWallet|CBWallet/i],
  ["trust", /Trust(Wallet)?\//i],
];
const OTHER_APP_BROWSERS =
  /FBAN|FBAV|Instagram|Line\/|MicroMessenger|Snapchat|Twitter|LinkedInApp|Telegram/i;

/** Recognises wallet apps and social apps whose built-in browsers cannot hold the user's wallet. */
export function detectInAppBrowser(userAgent: string): InAppBrowser | null {
  for (const [name, pattern] of WALLET_BROWSERS) {
    if (pattern.test(userAgent)) {
      return name;
    }
  }
  return OTHER_APP_BROWSERS.test(userAgent) ? "other-app" : null;
}
