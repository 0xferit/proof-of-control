import { realpathSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const STABLE_EXACT_VERSION = /^\d+\.\d+\.\d+$/;
const ALLOWED_REGISTRY = "https://registry.npmjs.org/";
const LOCK_PATH_PREFIX = "node_modules/";
const MILLISECONDS_PER_DAY = 86400000;
const REGISTRY_CONCURRENCY = 8;
const REQUEST_TIMEOUT_MS = 15000;
const OSV_BATCH_URL = "https://api.osv.dev/v1/querybatch";
const MALICIOUS_ADVISORY_PREFIX = "MAL-";

/** @typedef {{ allowedPrereleases: Record<string, string[]>; allowedFreshReleases: Record<string, string[]> }} DependencyPolicy */
/** @typedef {{ name: string; version: string; integrity: string }} LockedPackage */
/** @typedef {{ version?: string; resolved?: string; integrity?: string }} LockEntry */

/**
 * Offline checks: exact stable direct pins matching the lockfile, registry sources with integrity,
 * and no prerelease that `dependency-policy.json` does not name.
 *
 * @param {{ manifest: { dependencies?: Record<string, string>; devDependencies?: Record<string, string> }; lock: { packages: Record<string, LockEntry> }; policy: DependencyPolicy }} project
 * @returns {{ violations: string[]; locked: LockedPackage[] }}
 */
export function checkLockfile({ manifest, lock, policy }) {
  const violations = [];
  const direct = { ...manifest.dependencies, ...manifest.devDependencies };
  for (const [name, version] of Object.entries(direct)) {
    if (!STABLE_EXACT_VERSION.test(version)) {
      violations.push(`${name} must have an exact stable direct version, received ${version}`);
    }
    if (lock.packages[`${LOCK_PATH_PREFIX}${name}`]?.version !== version) {
      violations.push(`${name} differs between the manifest and lockfile`);
    }
  }
  const locked = [];
  for (const [path, entry] of Object.entries(lock.packages)) {
    if (path === "") continue;
    const name = path.split(LOCK_PATH_PREFIX).at(-1) ?? path;
    const version = entry.version ?? "";
    locked.push({ name, version, integrity: entry.integrity ?? "" });
    if (!entry.resolved?.startsWith(ALLOWED_REGISTRY) || !entry.integrity) {
      violations.push(`${path} must resolve to the registry with an integrity hash`);
    }
    if (version.includes("-") && !policy.allowedPrereleases[name]?.includes(version)) {
      violations.push(`${name}@${version} is an unapproved prerelease`);
    }
  }
  return { violations, locked };
}

/**
 * Checks one locked version against its registry metadata: published at least `minimumAgeDays`
 * before `now` (unless the policy names it as an allowed fresh release) and the same integrity.
 *
 * @param {LockedPackage} locked
 * @param {{ time?: Record<string, string>; versions?: Record<string, { dist?: { integrity?: string } }> }} metadata
 * @param {{ now: number; minimumAgeDays: number; policy: DependencyPolicy }} gate
 * @returns {string[]}
 */
export function checkPublication({ name, version, integrity }, metadata, gate) {
  const violations = [];
  const published = Date.parse(metadata.time?.[version] ?? "");
  const cutoff = gate.now - gate.minimumAgeDays * MILLISECONDS_PER_DAY;
  if (!Number.isFinite(published)) {
    violations.push(`${name}@${version} has no verified publication timestamp`);
  } else if (published > cutoff && !gate.policy.allowedFreshReleases[name]?.includes(version)) {
    violations.push(`${name}@${version} is younger than ${gate.minimumAgeDays} days`);
  }
  if (metadata.versions?.[version]?.dist?.integrity !== integrity) {
    violations.push(`${name}@${version} differs from its registry integrity manifest`);
  }
  return violations;
}

/**
 * Lists the OpenSSF malicious-package reports among OSV results.
 *
 * @param {LockedPackage[]} locked
 * @param {{ vulns?: { id: string }[] }[]} results OSV querybatch results, in the order of `locked`.
 * @returns {string[]}
 */
export function findMaliciousReports(locked, results) {
  return results.flatMap((result, index) =>
    (result.vulns ?? [])
      .filter(({ id }) => id.startsWith(MALICIOUS_ADVISORY_PREFIX))
      .map(
        ({ id }) =>
          `${locked[index]?.name}@${locked[index]?.version} is reported malicious in ${id}`,
      ),
  );
}

/** @param {string} name */
async function readProjectFile(name) {
  return readFile(new URL(`../${name}`, import.meta.url), "utf8");
}

/** @param {string} url @param {RequestInit} [init] */
async function fetchJson(url, init) {
  const response = await fetch(url, { ...init, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
  if (!response.ok) {
    throw new Error(`${url} answered ${response.status}`);
  }
  return response.json();
}

/** @param {string[]} violations */
function failOn(violations) {
  if (violations.length > 0) {
    throw new Error(violations.join("\n"));
  }
}

async function checkProject() {
  const ageConfig = (await readProjectFile(".npmrc"))
    .split(/\r?\n/)
    .find((line) => line.startsWith("min-release-age="));
  const minimumAgeDays = Number(ageConfig?.split("=").at(-1));
  if (!Number.isInteger(minimumAgeDays) || minimumAgeDays <= 0) {
    throw new Error("The npm configuration must specify a positive release age gate.");
  }
  const policy = JSON.parse(await readProjectFile("dependency-policy.json"));
  const { violations, locked } = checkLockfile({
    manifest: JSON.parse(await readProjectFile("package.json")),
    lock: JSON.parse(await readProjectFile("package-lock.json")),
    policy,
  });
  failOn(violations);

  const queries = locked.map(({ name, version }) => ({
    package: { name, ecosystem: "npm" },
    version,
  }));
  const osv = await fetchJson(OSV_BATCH_URL, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ queries }),
  });
  const failures = findMaliciousReports(locked, osv.results);

  const pending = [...locked];
  const gate = { now: Date.now(), minimumAgeDays, policy };
  await Promise.all(
    Array.from({ length: REGISTRY_CONCURRENCY }, async () => {
      for (let next = pending.pop(); next; next = pending.pop()) {
        const metadata = await fetchJson(`${ALLOWED_REGISTRY}${encodeURIComponent(next.name)}`);
        failures.push(...checkPublication(next, metadata, gate));
      }
    }),
  );
  failOn(failures);
  console.log(`Dependency policy passed for ${locked.length} locked packages.`);
}

const [, invokedScript] = process.argv;
if (invokedScript && realpathSync(invokedScript) === fileURLToPath(import.meta.url)) {
  await checkProject();
}
