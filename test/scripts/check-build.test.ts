import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { checkProject, findViolations } from "../../scripts/check-build.mjs";
import { MAX_BUNDLE_GZIP_BYTES } from "../../src/protocol/policy";

const withinBudget = MAX_BUNDLE_GZIP_BYTES;

function violationsFor(path: string, text: string): string[] {
  return findViolations({ sources: [{ path, text }], gzipBytes: withinBudget });
}

describe("findViolations", () => {
  it.each([
    "await provider.request({ method: 'eth_chainId' });",
    "await provider\n  ?.request ({ method: 'eth_chainId' });",
    "await provider['request']({ method: 'eth_chainId' });",
  ])("allows the wallet request %j only under src/wallet", (call) => {
    expect(violationsFor("src/ui/x.ts", call)).toHaveLength(1);
    expect(violationsFor("src/wallet/x.ts", call)).toEqual([]);
  });

  it.each([
    "node.innerHTML = text;",
    "node.outerHTML = text;",
    "node.insertAdjacentHTML('beforeend', text);",
    "document.write(text);",
    "document . write (text);",
    "eval(text);",
    'node["innerHTML"] = text;',
    "globalThis.eval(text);",
    "window.document.writeln(text);",
    "(0, eval)(text);",
    "const run = eval;",
    "const { innerHTML } = node;",
    "const { innerHTML: html } = node;",
    "const { eval: run } = globalThis;",
    "const { eval } = globalThis;",
    "const { write } = document;",
  ])("flags the HTML sink or eval in %s anywhere in src", (text) => {
    expect(violationsFor("src/wallet/x.ts", text)).toHaveLength(1);
  });

  it("enforces the gzip budget at its exact boundary", () => {
    expect(findViolations({ sources: [], gzipBytes: MAX_BUNDLE_GZIP_BYTES + 1 })).toHaveLength(1);
    expect(findViolations({ sources: [], gzipBytes: MAX_BUNDLE_GZIP_BYTES })).toEqual([]);
  });

  it.each([
    'import { secp256k1 } from "@noble/curves/secp256k1.js";',
    'const lazy = import("@noble/hashes/sha2.js");',
    'import /* side effect */ "@noble/curves/ed25519.js";',
    'export { sha256 } from "@noble/hashes/sha2.js";',
    "const lazy = import(`@noble/hashes/sha2.js`);",
  ])("allows the noble import %j only in evm and seal", (text) => {
    expect(violationsFor("src/ui/x.ts", text)).toHaveLength(1);
    expect(violationsFor("src/protocol/evm.ts", text)).toEqual([]);
    expect(violationsFor("src/protocol/seal.ts", text)).toEqual([]);
  });

  it.each([
    "const [innerHTML] = parts;",
    "type Shape = { eval: string; innerHTML: string };",
    "const shape = { eval: 1 };",
    "interface Reader { innerHTML(): string }",
  ])("passes code that only declares a name, as in %s", (text) => {
    expect(violationsFor("src/ui/x.ts", text)).toEqual([]);
  });

  it("passes code that only names the banned words in strings or other identifiers", () => {
    const text = [
      'const label = "innerHTML and eval(x) and provider.request(y)";',
      'const credit = "@noble/curves by Paul Miller";',
      "node.textContent = evaluation;",
    ].join("\n");
    expect(violationsFor("src/ui/x.ts", text)).toEqual([]);
  });
});

describe("checkProject", () => {
  let root = "";

  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  async function projectWith(source: string, built = true): Promise<string> {
    root = await mkdtemp(join(tmpdir(), "check-build-"));
    await mkdir(join(root, "src/ui"), { recursive: true });
    await writeFile(join(root, "src/ui/main.ts"), source);
    if (built) {
      await mkdir(join(root, "dist"));
      await writeFile(join(root, "dist/index.js"), "console.log(1);");
    }
    return root;
  }

  it("passes a clean build and rejects a build that breaks a rule", async () => {
    await expect(checkProject(await projectWith("export {};"))).resolves.toBeUndefined();
    await rm(root, { recursive: true, force: true });
    await expect(checkProject(await projectWith("eval(code);"))).rejects.toThrow("eval");
  });

  it("rejects a project whose build output is missing", async () => {
    await expect(checkProject(await projectWith("export {};", false))).rejects.toThrow("dist");
  });
});
