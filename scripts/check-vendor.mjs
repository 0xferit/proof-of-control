import { execFileSync } from "node:child_process";
import { mkdirSync, readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { BYTES_PER_KIB } from "../src/protocol/policy.ts";

const VENDOR_DIRECTORY = fileURLToPath(new URL("../vendor/longfellow-zk/", import.meta.url));
const UPSTREAM_FILE = "UPSTREAM";
const GIT_OUTPUT_MAX_MIB = 64;
const GIT_OUTPUT_MAX_BYTES = GIT_OUTPUT_MAX_MIB * BYTES_PER_KIB * BYTES_PER_KIB;

/** @param {string} directory */
function vendoredEntries(directory) {
  return readdirSync(directory, { recursive: true, withFileTypes: true })
    .filter((entry) => !entry.isDirectory())
    .map((entry) => ({
      path: relative(directory, join(entry.parentPath, entry.name)).split(sep).join("/"),
      isFile: entry.isFile(),
    }))
    .filter(({ path }) => path !== UPSTREAM_FILE);
}

/** @param {string} directory @param {string[]} args */
function git(directory, args) {
  return execFileSync("git", ["-C", directory, ...args], { maxBuffer: GIT_OUTPUT_MAX_BYTES });
}

/**
 * Fetches the upstream commit named in `<vendorDirectory>/UPSTREAM` into `scratch` and lists
 * every vendored entry that is not a plain file (a symlink could redirect the compiler), is
 * missing upstream, or differs from it byte for byte. Throws when
 * `UPSTREAM` lacks the URL or the commit, or the fetch fails.
 *
 * @param {string} vendorDirectory the vendored tree, with `UPSTREAM` at its root.
 * @param {string} scratch an empty or reusable directory for the upstream fetch.
 * @returns {string[]} the paths that do not match.
 */
export function vendorMismatches(vendorDirectory, scratch) {
  const [url, commit] = readFileSync(join(vendorDirectory, UPSTREAM_FILE), "utf8")
    .trim()
    .split("\n");
  if (url === undefined || commit === undefined) {
    throw new Error(`${UPSTREAM_FILE} must hold the repository URL and the commit, one per line.`);
  }
  mkdirSync(scratch, { recursive: true });
  git(scratch, ["init", "--quiet"]);
  git(scratch, ["fetch", "--quiet", "--depth", "1", url, commit]);
  return vendoredEntries(vendorDirectory)
    .filter(({ path, isFile }) => {
      if (!isFile) {
        return true;
      }
      let upstream;
      try {
        upstream = git(scratch, ["show", `${commit}:${path}`]);
      } catch {
        return true;
      }
      return !upstream.equals(readFileSync(join(vendorDirectory, path)));
    })
    .map(({ path }) => path);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const scratch = process.argv[2];
  if (scratch === undefined) {
    console.error("usage: node scripts/check-vendor.mjs <scratch directory>");
    process.exit(2);
  }
  const mismatches = vendorMismatches(VENDOR_DIRECTORY, scratch);
  if (mismatches.length > 0) {
    console.error(`Vendored files differ from upstream:\n${mismatches.join("\n")}`);
    process.exit(1);
  }
  console.log(
    `Vendored Longfellow matches upstream (${vendoredEntries(VENDOR_DIRECTORY).length} files).`,
  );
}
