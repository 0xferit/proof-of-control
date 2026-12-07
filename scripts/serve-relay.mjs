import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { MAILBOX_BINDING } from "../src/worker/bindings.ts";
import {
  buildRelayWorker,
  COMPATIBILITY_DATE,
  WORKER_DIRECTORY,
  WORKER_FILE,
} from "./relay-worker.mjs";

/** @type {{ default: string }} */
const workerd = createRequire(import.meta.url)("workerd");
const RELAY_SERVICE = "relay";
const STORAGE_SERVICE = "storage";
const SIGNALS = ["SIGINT", "SIGTERM", "SIGHUP"];

/**
 * The workerd configuration for the relay Worker: one Durable Object namespace with SQLite
 * storage on a local disk directory, served over plain HTTP.
 *
 * @param {{ address: string; storageDirectory: string; mailboxClassName: string }} options
 */
export function workerdConfig({ address, storageDirectory, mailboxClassName }) {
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
  bindings = [(name = ${JSON.stringify(MAILBOX_BINDING)}, durableObjectNamespace = ${JSON.stringify(mailboxClassName)})],
  durableObjectNamespaces = [(className = ${JSON.stringify(mailboxClassName)}, uniqueKey = ${JSON.stringify(mailboxClassName)}, enableSql = true)],
  durableObjectStorage = (localDisk = ${JSON.stringify(STORAGE_SERVICE)}),
);
`;
}

/** @param {string} address host and port to listen on */
async function serve(address) {
  const { mailboxClassName } = await buildRelayWorker();
  const storageDirectory = mkdtempSync(join(tmpdir(), "relay-storage-"));
  const configPath = join(WORKER_DIRECTORY, "relay.capnp");
  mkdirSync(WORKER_DIRECTORY, { recursive: true });
  writeFileSync(configPath, workerdConfig({ address, storageDirectory, mailboxClassName }));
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
