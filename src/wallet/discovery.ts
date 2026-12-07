import type { Eip1193Provider } from "./request";

const DISCOVERY_WAIT_MS = 300;
const IMAGE_DATA_URI = "data:image/";
const ANNOUNCE_EVENT = "eip6963:announceProvider";
const REQUEST_EVENT = "eip6963:requestProvider";
const LEGACY_WALLET_ID = "window.ethereum";
const LEGACY_WALLET_NAME = "Browser wallet";

/** A wallet found in this browser. */
export type WalletInfo = {
  uuid: string;
  name: string;
  rdns: string;
  icon: string;
  provider: Eip1193Provider;
};

type Announcement = {
  info: { uuid: string; name: string; icon?: unknown; rdns?: unknown };
  provider: Eip1193Provider;
};

type WindowLike = EventTarget & { ethereum?: Eip1193Provider };

function isAnnouncement(detail: unknown): detail is Announcement {
  if (typeof detail !== "object" || detail === null) {
    return false;
  }
  const { info, provider } = detail as Partial<Announcement>;
  return (
    typeof info?.uuid === "string" &&
    typeof info.name === "string" &&
    typeof provider?.request === "function"
  );
}

/**
 * Finds wallets through EIP-6963, waiting briefly for them to announce, and falls back to the
 * legacy `window.ethereum` entry. Icons are kept only when they are inline images.
 */
export async function discoverWallets(
  windowRef: WindowLike = window,
  waitMs: number = DISCOVERY_WAIT_MS,
): Promise<WalletInfo[]> {
  const found = new Map<string, WalletInfo>();
  const onAnnounce = (event: Event): void => {
    const detail = (event as CustomEvent).detail;
    if (isAnnouncement(detail) && !found.has(detail.info.uuid)) {
      const { uuid, name, rdns, icon } = detail.info;
      found.set(uuid, {
        uuid,
        name,
        rdns: typeof rdns === "string" ? rdns : "",
        icon: typeof icon === "string" && icon.startsWith(IMAGE_DATA_URI) ? icon : "",
        provider: detail.provider,
      });
    }
  };
  windowRef.addEventListener(ANNOUNCE_EVENT, onAnnounce);
  windowRef.dispatchEvent(new Event(REQUEST_EVENT));
  await new Promise((resolve) => setTimeout(resolve, waitMs));
  windowRef.removeEventListener(ANNOUNCE_EVENT, onAnnounce);
  if (found.size === 0 && windowRef.ethereum !== undefined) {
    return [
      {
        uuid: LEGACY_WALLET_ID,
        name: LEGACY_WALLET_NAME,
        rdns: "",
        icon: "",
        provider: windowRef.ethereum,
      },
    ];
  }
  return [...found.values()];
}
