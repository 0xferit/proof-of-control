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

/** The parts of `navigator` that tell a phone or tablet from a computer. */
export type NavigatorLike = {
  userAgentData?: { mobile?: boolean };
  userAgent: string;
  maxTouchPoints: number;
};

const PHONE_OR_TABLET = /iPhone|iPad|iPod|Android|Mobile/i;
const MAC = /Macintosh/;
const IPAD_MIN_TOUCH_POINTS = 2;

/** Whether the page runs on a phone or tablet, counting an iPad that reports itself as a Mac. */
export function isPhoneOrTablet(navigatorLike: NavigatorLike): boolean {
  const { userAgentData, userAgent, maxTouchPoints } = navigatorLike;
  const iPadAsMac = MAC.test(userAgent) && maxTouchPoints >= IPAD_MIN_TOUCH_POINTS;
  return userAgentData?.mobile === true || PHONE_OR_TABLET.test(userAgent) || iPadAsMac;
}
