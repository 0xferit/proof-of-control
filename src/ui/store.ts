import { decodeLink, isConclusive, type Link, type Verdict } from "../protocol";

const KEY_PREFIX = "wallet-proof:";
const PROBE_KEY = `${KEY_PREFIX}probe`;

type Kind = "request" | "verdict";

const memory = new Map<string, string>();

function browserStorage(): Storage | null {
  try {
    window.localStorage.setItem(PROBE_KEY, "1");
    window.localStorage.removeItem(PROBE_KEY);
    return window.localStorage;
  } catch {
    return null;
  }
}

function keyPrefixOf(kind: Kind): string {
  return `${KEY_PREFIX}${kind}:`;
}

/** Storage keys of private link codes start with this prefix. */
export const REQUEST_KEY_PREFIX = keyPrefixOf("request");

function keyOf(kind: Kind, requestIdHex: string): string {
  return `${keyPrefixOf(kind)}${requestIdHex}`;
}

function read(kind: Kind, requestIdHex: string): string | null {
  const key = keyOf(kind, requestIdHex);
  const storage = browserStorage();
  return storage ? storage.getItem(key) : (memory.get(key) ?? null);
}

function write(kind: Kind, requestIdHex: string, value: string): void {
  const key = keyOf(kind, requestIdHex);
  const storage = browserStorage();
  if (storage) {
    storage.setItem(key, value);
  } else {
    memory.set(key, value);
  }
}

/** True when this browser lets the page write storage right now; false when it is blocked. */
export function storageIsAvailable(): boolean {
  return browserStorage() !== null;
}

/** Private link code of a request this device holds, made here or imported, by its request id hex. */
export function loadPrivateCode(requestIdHex: string): string | null {
  return read("request", requestIdHex);
}

/** The stored request as a decoded private link, or null when none is stored or it is unreadable. */
export function loadRequest(requestIdHex: string): Extract<Link, { type: "private" }> | null {
  const code = loadPrivateCode(requestIdHex);
  const link = code === null ? null : decodeLink(code);
  return link?.ok && link.value.type === "private" ? link.value : null;
}

export function savePrivateCode(requestIdHex: string, code: string): void {
  write("request", requestIdHex, code);
}

/** The last conclusive verdict saved for a request, shown again when its page is reopened. */
export function loadVerdict(requestIdHex: string): Verdict | null {
  const raw = read("verdict", requestIdHex);
  return raw === null ? null : (JSON.parse(raw) as Verdict);
}

/** Saves a conclusive verdict; failures to read or check are ignored so they cannot replace a result. */
export function saveVerdict(requestIdHex: string, verdict: Verdict): void {
  if (isConclusive(verdict)) {
    write("verdict", requestIdHex, JSON.stringify(verdict));
  }
}
