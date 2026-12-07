import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "vite";
import { MAILBOX_BINDING } from "../src/worker/bindings.ts";
import { WORKER_CONFIG_FILE, WORKER_FILE, WORKER_OUT_DIR } from "../vite.worker.config.ts";

/** @type {{ default: string }} */
const workerd = createRequire(import.meta.url)("workerd");
const ROOT = fileURLToPath(new URL("..", import.meta.url));
const WORKER_CONFIG = resolve(ROOT, WORKER_CONFIG_FILE);
const WORKER_DIRECTORY = resolve(ROOT, WORKER_OUT_DIR);
const RELAY_SERVICE = "relay";
const STORAGE_SERVICE = "storage";
const COMPATIBILITY_DATE = "2026-11-01";
const SIGNALS = ["SIGINT", "SIGTERM", "SIGHUP"];

/**
 * The Durable Object class a built Worker exports: its one named export besides the default
 * handler, read from the bundle's closing `export { ... }` statement.
 *
 * @param {string} bundle
 */
export function exportedMailboxClass(bundle) {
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
  if (names.length !== 1 || names[0] === undefined) {
    throw new Error(
      `Expected one Durable Object class export, found: ${names.join(", ") || "none"}`,
    );
  }
  return names[0];
}

/**
 * The workerd configuration for the relay Worker: one Durable Object namespace with SQLite
 * storage on a local disk directory, served over plain HTTP.
 *
 * @param {{ address: string; storageDirectory: string; mailboxClass: string }} options
 */
export function workerdConfig({ address, storageDirectory, mailboxClass }) {
  return `using Workerd = import "/workerd/workerd.capnp";

const config :Workerd.Config = (
  services = [
    (name = ${JSON.stringify(RELAY_SERVICE)}, worker = .relay),
    (name = ${JSON.stringify(STORAGE_SERVICE)}, disk = (path = ${JSON.stringify(storageDirectory)}, writable = true)),
  ],
  sockets = [(name = "http", address = "${address}", http = (), service = ${JSON.stringify(RELAY_SERVICE)})],
);

const relay :Workerd.Worker = (
  modules = [(name = ${JSON.stringify(WORKER_FILE)}, esModule = embed ${JSON.stringify(WORKER_FILE)})],
  compatibilityDate = ${JSON.stringify(COMPATIBILITY_DATE)},
  bindings = [(name = ${JSON.stringify(MAILBOX_BINDING)}, durableObjectNamespace = ${JSON.stringify(mailboxClass)})],
  durableObjectNamespaces = [(className = ${JSON.stringify(mailboxClass)}, uniqueKey = ${JSON.stringify(mailboxClass)}, enableSql = true)],
  durableObjectStorage = (localDisk = ${JSON.stringify(STORAGE_SERVICE)}),
);
`;
}

/** @param {string} address host and port to listen on */
async function serve(address) {
  await build({ root: ROOT, configFile: WORKER_CONFIG, logLevel: "warn" });
  const storageDirectory = mkdtempSync(join(tmpdir(), "relay-storage-"));
  const configPath = join(WORKER_DIRECTORY, "relay.capnp");
  mkdirSync(WORKER_DIRECTORY, { recursive: true });
  const mailboxClass = exportedMailboxClass(
    readFileSync(join(WORKER_DIRECTORY, WORKER_FILE), "utf8"),
  );
  writeFileSync(configPath, workerdConfig({ address, storageDirectory, mailboxClass }));
  const child = spawn(workerd.default, ["serve", "--experimental", configPath], {
    stdio: "inherit",
  });
  const stop = () => {
    child.kill("SIGTERM");
    rmSync(storageDirectory, { recursive: true, force: true });
  };
  for (const signal of SIGNALS) {
    process.on(signal, () => {
      stop();
      process.exit(0);
    });
  }
  process.on("exit", stop);
  child.on("exit", (code) => process.exit(code ?? 1));
}

const [, invokedScript, origin] = process.argv;
if (invokedScript && realpathSync(invokedScript) === fileURLToPath(import.meta.url)) {
  if (origin === undefined) {
    throw new Error("Usage: node scripts/serve-relay.mjs <origin>");
  }
  await serve(new URL(origin).host);
}
