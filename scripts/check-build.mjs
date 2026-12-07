import { realpathSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import { join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import ts from "typescript";
import { resolveConfig } from "vite";
import { MAX_BUNDLE_GZIP_BYTES } from "../src/protocol/policy.ts";

const SOURCE_DIRECTORY = "src";
const WALLET_DIRECTORY = `${SOURCE_DIRECTORY}/wallet/`;
const NOBLE_PACKAGE_PREFIX = "@noble/";
const NOBLE_IMPORTERS = [
  `${SOURCE_DIRECTORY}/protocol/evm.ts`,
  `${SOURCE_DIRECTORY}/protocol/seal.ts`,
];
const HTML_SINKS = new Set(["innerHTML", "outerHTML", "insertAdjacentHTML"]);
const DOCUMENT = "document";
const DOCUMENT_WRITERS = new Set(["write", "writeln"]);
const EVAL = "eval";
const REQUEST_METHOD = "request";

/**
 * @param {ts.Node} node
 * @returns {{ name: string; object: ts.Expression | undefined } | undefined}
 */
function memberNamedBy(node) {
  if (ts.isPropertyAccessExpression(node)) {
    return { name: node.name.text, object: node.expression };
  }
  if (ts.isElementAccessExpression(node) && ts.isStringLiteralLike(node.argumentExpression)) {
    return { name: node.argumentExpression.text, object: node.expression };
  }
  if (ts.isBindingElement(node) && ts.isObjectBindingPattern(node.parent)) {
    const key = node.propertyName ?? node.name;
    const declaration = node.parent.parent;
    if (ts.isIdentifier(key) || ts.isStringLiteralLike(key)) {
      const object = ts.isVariableDeclaration(declaration) ? declaration.initializer : undefined;
      return { name: key.text, object };
    }
  }
  return undefined;
}

/** @param {ts.Node | undefined} node */
function isDocument(node) {
  if (node === undefined) return false;
  return (
    (ts.isIdentifier(node) && node.text === DOCUMENT) || memberNamedBy(node)?.name === DOCUMENT
  );
}

/** @param {ts.Identifier} node */
function isNameOfMemberOrDeclaration(node) {
  const parent = /** @type {{ name?: ts.Node; propertyName?: ts.Node }} */ (node.parent);
  return parent.name === node || parent.propertyName === node;
}

/** @param {ts.Node} node */
function importsNoble(node) {
  const specifier =
    ts.isImportDeclaration(node) || ts.isExportDeclaration(node)
      ? node.moduleSpecifier
      : ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword
        ? node.arguments[0]
        : undefined;
  return Boolean(
    specifier &&
      ts.isStringLiteralLike(specifier) &&
      specifier.text.startsWith(NOBLE_PACKAGE_PREFIX),
  );
}

/** @param {ts.Node} node @param {string} path @returns {string | undefined} */
function ruleBrokenBy(node, path) {
  const member = memberNamedBy(node);
  if (member !== undefined) {
    if (HTML_SINKS.has(member.name)) return `uses the HTML sink ${member.name}`;
    if (member.name === EVAL) return `uses ${EVAL}`;
    if (DOCUMENT_WRITERS.has(member.name) && isDocument(member.object)) {
      return `uses ${DOCUMENT}.${member.name}`;
    }
  }
  if (ts.isIdentifier(node) && node.text === EVAL && !isNameOfMemberOrDeclaration(node)) {
    return `uses ${EVAL}`;
  }
  if (ts.isCallExpression(node)) {
    if (
      memberNamedBy(node.expression)?.name === REQUEST_METHOD &&
      !path.startsWith(WALLET_DIRECTORY)
    ) {
      return `calls .${REQUEST_METHOD}( outside ${WALLET_DIRECTORY}`;
    }
  }
  if (importsNoble(node) && !NOBLE_IMPORTERS.includes(path)) {
    return `imports ${NOBLE_PACKAGE_PREFIX} outside ${NOBLE_IMPORTERS.join(" and ")}`;
  }
  return undefined;
}

/**
 * Checks a build against the bundle rules of the design (section 6), parsing each source.
 *
 * @param {{ sources: { path: string; text: string }[]; gzipBytes: number }} build
 *   `sources` are the files under `src/`, each `path` relative to the project root with `/`
 *   separators; `gzipBytes` is the summed gzip size of the built files.
 * @returns {string[]} one `path:line message` per offending node, plus one for the budget.
 */
export function findViolations({ sources, gzipBytes }) {
  const violations = [];
  for (const { path, text } of sources) {
    const file = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true);
    /** @param {ts.Node} node */
    const visit = (node) => {
      const broken = ruleBrokenBy(node, path);
      if (broken) {
        const line = file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1;
        violations.push(`${path}:${line} ${broken}`);
      }
      ts.forEachChild(node, visit);
    };
    visit(file);
  }
  if (gzipBytes > MAX_BUNDLE_GZIP_BYTES) {
    violations.push(`bundle is ${gzipBytes} bytes gzipped, over ${MAX_BUNDLE_GZIP_BYTES}`);
  }
  return violations;
}

/** @param {string} directory */
async function listFiles(directory) {
  const entries = await readdir(directory, { recursive: true, withFileTypes: true });
  return entries
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name));
}

/**
 * Checks the project at `root` after `vite build`, reading the output directory from Vite's
 * resolved configuration. Rejects with every violation; resolves when the build passes.
 *
 * @param {string} root absolute project directory.
 */
export async function checkProject(root) {
  const config = await resolveConfig({ root, logLevel: "silent" }, "build");
  const sourcePaths = await listFiles(join(root, SOURCE_DIRECTORY));
  const sources = await Promise.all(
    sourcePaths.map(async (path) => ({
      path: relative(root, path).split(sep).join("/"),
      text: await readFile(path, "utf8"),
    })),
  );
  const builtPaths = await listFiles(resolve(config.root, config.build.outDir));
  const built = await Promise.all(builtPaths.map((path) => readFile(path)));
  const gzipBytes = built.reduce((total, bytes) => total + gzipSync(bytes).length, 0);
  const violations = findViolations({ sources, gzipBytes });
  if (violations.length > 0) {
    throw new Error(violations.join("\n"));
  }
  console.log(`Build gate passed: ${sources.length} source files, ${gzipBytes} bytes gzipped.`);
}

const [, invokedScript] = process.argv;
if (invokedScript && realpathSync(invokedScript) === fileURLToPath(import.meta.url)) {
  await checkProject(fileURLToPath(new URL("..", import.meta.url)));
}
