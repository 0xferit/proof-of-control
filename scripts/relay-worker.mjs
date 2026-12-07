import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "vite";
import { WORKER_CONFIG_FILE, WORKER_FILE, WORKER_OUT_DIR } from "../vite.worker.config.ts";

export { WORKER_FILE };

const MAILBOX_CLASS_EXPORTS = 1;
export const COMPATIBILITY_DATE = "2026-11-01";

export const ROOT = fileURLToPath(new URL("..", import.meta.url));
export const WORKER_DIRECTORY = resolve(ROOT, WORKER_OUT_DIR);

/**
 * The name of the Durable Object class a built Worker exports: its one named export besides the default
 * handler, read from the bundle's closing `export { ... }` statement.
 *
 * @param {string} bundle
 */
export function exportedMailboxClassName(bundle) {
  const statements = [...bundle.matchAll(/export\s*\{([^}]*)\}/g)];
  const names = (statements.at(-1)?.[1] ?? "")
    .split(",")
    .map((entry) =>
      entry
        .trim()
        .split(/\s+as\s+/)
        .at(-1),
    )
    .filter((name) => name && name !== "default");
  if (names.length !== MAILBOX_CLASS_EXPORTS || names[0] === undefined) {
    throw new Error(
      `Expected one Durable Object class export, found: ${names.join(", ") || "none"}`,
    );
  }
  return names[0];
}

/** Builds the relay Worker and returns its bundle with the Durable Object class it exports. */
export async function buildRelayWorker() {
  await build({ root: ROOT, configFile: resolve(ROOT, WORKER_CONFIG_FILE), logLevel: "warn" });
  const bundle = readFileSync(join(WORKER_DIRECTORY, WORKER_FILE), "utf8");
  return { bundle, mailboxClassName: exportedMailboxClassName(bundle) };
}
