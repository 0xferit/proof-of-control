import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { files, headers, version } from "virtual:local-site";
import { APP_NAME } from "../ui/brand";
import { serveLocalApp } from "./server";

const HEX_ENCODING = "hex";

const sha256 = createHash("sha256")
  .update(readFileSync(fileURLToPath(import.meta.url)))
  .digest(HEX_ENCODING);

try {
  const app = await serveLocalApp({
    files,
    headers,
    about: { version, sha256 },
  });
  console.log(`${APP_NAME} local ${version}\nOpen ${app.url}\nSHA-256 ${sha256}`);
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
