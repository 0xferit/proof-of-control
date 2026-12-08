import type { Site } from "./types";

export const LOCAL_HOST = "127.0.0.1";
export const LOCAL_PORT = 38547;
const LOCAL_AUTHORITY = `${LOCAL_HOST}:${LOCAL_PORT}`;

/** Where the local app serves the site; the signed text of a local request names this site. */
export const LOCAL_SITE: Site = { host: LOCAL_AUTHORITY, origin: `http://${LOCAL_AUTHORITY}` };

export const SOURCE_REPOSITORY = "https://github.com/0xferit/proof-of-control";

/** Where people download the local app and read its SHA-256. */
export const LOCAL_APP_RELEASES = `${SOURCE_REPOSITORY}/releases`;

/** Whether a page is in local mode: its origin is the one the local app serves. */
export function isLocalSite(site: Site): boolean {
  return site.origin === LOCAL_SITE.origin;
}
