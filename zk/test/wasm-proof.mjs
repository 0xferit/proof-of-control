import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { runnerImport } from "vite";

const USAGE_EXIT = 2;
const [outputPath] = process.argv.slice(2);
if (outputPath === undefined) {
  console.error("usage: node zk/test/wasm-proof.mjs <proof output path>");
  process.exit(USAGE_EXIT);
}

const load = async (path) =>
  (await runnerImport(fileURLToPath(new URL(path, import.meta.url)))).module;
const { loadZk, ZK_MODULE_URL } = await load("../../src/zk/index.ts");
const { readZkVectors } = await load("../../test/support/zk-vectors.ts");
const zk = await loadZk(readFileSync(ZK_MODULE_URL));
const proof = zk.prove(readZkVectors().input);
if (proof === null) {
  console.error("the WebAssembly module could not prove the test vector");
  process.exit(1);
}
writeFileSync(outputPath, proof);
console.log(`WebAssembly proof written (${proof.length} bytes)`);
