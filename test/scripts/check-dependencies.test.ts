import { describe, expect, it } from "vitest";
import {
  checkLockfile,
  checkPublication,
  findMaliciousReports,
} from "../../scripts/check-dependencies.mjs";

const REGISTRY_TARBALL = "https://registry.npmjs.org/a/-/a-1.0.0.tgz";
const emptyPolicy = { allowedPrereleases: {}, allowedFreshReleases: {} };
type LockPackages = Parameters<typeof checkLockfile>[0]["lock"]["packages"];

function project(manifestVersion: string, lockedVersion: string, resolved = REGISTRY_TARBALL) {
  const packages: LockPackages = {
    "": {},
    "node_modules/a": { version: lockedVersion, resolved, integrity: "sha512-a" },
  };
  return {
    manifest: { devDependencies: { a: manifestVersion } },
    lock: { packages },
    policy: emptyPolicy,
  };
}

describe("checkLockfile", () => {
  it("accepts an exact stable pin resolved from the registry", () => {
    const { violations, locked } = checkLockfile(project("1.0.0", "1.0.0"));
    expect(violations).toEqual([]);
    expect(locked).toEqual([{ name: "a", version: "1.0.0", integrity: "sha512-a" }]);
  });

  it("rejects a range, a manifest and lockfile mismatch and a non-registry source", () => {
    expect(checkLockfile(project("^1.0.0", "1.0.0")).violations).toHaveLength(2);
    expect(checkLockfile(project("1.0.0", "1.0.1")).violations).toHaveLength(1);
    const fromGit = project("1.0.0", "1.0.0", "git+https://example.com/a.git");
    expect(checkLockfile(fromGit).violations).toHaveLength(1);
  });

  it("rejects a locked prerelease unless the policy names that exact version", () => {
    const prerelease = project("1.0.0", "1.0.0");
    prerelease.lock.packages["node_modules/a/node_modules/b"] = {
      version: "2.0.0-beta.2",
      resolved: REGISTRY_TARBALL,
      integrity: "sha512-b",
    };
    expect(checkLockfile(prerelease).violations).toHaveLength(1);
    const allowed = {
      ...prerelease,
      policy: { ...emptyPolicy, allowedPrereleases: { b: ["2.0.0-beta.2"] } },
    };
    expect(checkLockfile(allowed).violations).toEqual([]);
  });
});

describe("checkPublication", () => {
  const minimumAgeDays = 15;
  const now = Date.parse("2026-12-07T00:00:00Z");
  const cutoff = "2026-11-22T00:00:00.000Z";
  const locked = { name: "a", version: "1.0.0", integrity: "sha512-a" };
  const metadataPublishedAt = (time: string) => ({
    time: { "1.0.0": time },
    versions: { "1.0.0": { dist: { integrity: "sha512-a" } } },
  });
  const gate = { now, minimumAgeDays, policy: emptyPolicy };

  it("enforces the age gate at its exact boundary", () => {
    expect(checkPublication(locked, metadataPublishedAt(cutoff), gate)).toEqual([]);
    const oneMsLate = "2026-11-22T00:00:00.001Z";
    expect(checkPublication(locked, metadataPublishedAt(oneMsLate), gate)).toHaveLength(1);
  });

  it("lets a fresh release through only when the policy names it", () => {
    const fresh = metadataPublishedAt("2026-12-06T00:00:00Z");
    const policy = { ...emptyPolicy, allowedFreshReleases: { a: ["1.0.0"] } };
    expect(checkPublication(locked, fresh, { ...gate, policy })).toEqual([]);
  });

  it("rejects a missing timestamp and an integrity that differs from the registry", () => {
    expect(checkPublication(locked, { versions: {} }, gate)).toHaveLength(2);
    const tampered = { ...locked, integrity: "sha512-other" };
    expect(checkPublication(tampered, metadataPublishedAt(cutoff), gate)).toHaveLength(1);
  });
});

describe("findMaliciousReports", () => {
  it("flags OpenSSF malicious-package reports and ignores ordinary advisories", () => {
    const locked = [
      { name: "a", version: "1.0.0", integrity: "x" },
      { name: "b", version: "1.0.0", integrity: "y" },
    ];
    const results = [{ vulns: [{ id: "GHSA-0000-0000-0000" }] }, { vulns: [{ id: "MAL-2025-1" }] }];
    expect(findMaliciousReports(locked, results)).toEqual([
      "b@1.0.0 is reported malicious in MAL-2025-1",
    ]);
  });
});
