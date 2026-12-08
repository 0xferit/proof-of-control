export { discoverWallets, type WalletInfo } from "./discovery";
export { describeWalletError, PROVIDER_ERROR_CODES } from "./errors";
export {
  detectInAppBrowser,
  type InAppBrowser,
  isPhoneOrTablet,
  type NavigatorLike,
} from "./inapp";
export {
  type AllowedMethod,
  type Eip1193Provider,
  type WalletProblem,
  walletRequest,
} from "./request";
