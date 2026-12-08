import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { vendorMismatches } from "../../scripts/check-vendor.mjs";

const UPSTREAM_TEXT = "int upstream();\n";
const VENDORED_PATH = "lib/a.h";

const directories: string[] = [];
afterEach(async () => {
  await Promise.all(
    directories.splice(0).map((path) => rm(path, { recursive: true, force: true })),
  );
});

async function scratchDirectory(): Promise<string> {
  const path = await mkdtemp(join(tmpdir(), "check-vendor-"));
  directories.push(path);
  return path;
}

async function upstreamCommit(): Promise<{ url: string; commit: string }> {
  const repository = await scratchDirectory();
  const git = (args: string[], input?: string) =>
    execFileSync("git", ["-C", repository, ...args], {
      encoding: "utf8",
      input,
      env: {
        ...process.env,
        GIT_AUTHOR_NAME: "t",
        GIT_AUTHOR_EMAIL: "t@example.com",
        GIT_COMMITTER_NAME: "t",
        GIT_COMMITTER_EMAIL: "t@example.com",
      },
    }).trim();
  git(["init", "--quiet"]);
  const blob = git(["hash-object", "-w", "--stdin"], UPSTREAM_TEXT);
  const directoryTree = git(["mktree"], `100644 blob ${blob}\t${basename(VENDORED_PATH)}\n`);
  const rootTree = git(["mktree"], `040000 tree ${directoryTree}\t${dirname(VENDORED_PATH)}\n`);
  return { url: repository, commit: git(["commit-tree", rootTree, "-m", "upstream"]) };
}

async function vendorTree(upstream: string, files: Record<string, string>): Promise<string> {
  const vendor = await scratchDirectory();
  await writeFile(join(vendor, "UPSTREAM"), upstream);
  for (const [path, text] of Object.entries(files)) {
    await mkdir(join(vendor, path, ".."), { recursive: true });
    await writeFile(join(vendor, path), text);
  }
  return vendor;
}

describe("vendorMismatches", () => {
  it("finds nothing when every vendored file matches the upstream commit", async () => {
    const { url, commit } = await upstreamCommit();
    const vendor = await vendorTree(`${url}\n${commit}\n`, { [VENDORED_PATH]: UPSTREAM_TEXT });
    expect(vendorMismatches(vendor, await scratchDirectory())).toEqual([]);
  });

  it("names a vendored file that differs from upstream by one byte", async () => {
    const { url, commit } = await upstreamCommit();
    const vendor = await vendorTree(`${url}\n${commit}\n`, {
      [VENDORED_PATH]: `${UPSTREAM_TEXT} `,
    });
    expect(vendorMismatches(vendor, await scratchDirectory())).toEqual([VENDORED_PATH]);
  });

  it("names a vendored file that upstream does not have", async () => {
    const { url, commit } = await upstreamCommit();
    const vendor = await vendorTree(`${url}\n${commit}\n`, {
      [VENDORED_PATH]: UPSTREAM_TEXT,
      "lib/extra.h": "int extra();\n",
    });
    expect(vendorMismatches(vendor, await scratchDirectory())).toEqual(["lib/extra.h"]);
  });

  it("names a vendored symlink even when it points at a matching file", async () => {
    const { url, commit } = await upstreamCommit();
    const target = "lib/real.h";
    const vendor = await vendorTree(`${url}\n${commit}\n`, { [target]: UPSTREAM_TEXT });
    await symlink(join(vendor, target), join(vendor, VENDORED_PATH));
    expect(vendorMismatches(vendor, await scratchDirectory())).toContain(VENDORED_PATH);
  });

  it("refuses an UPSTREAM file without a commit", async () => {
    const { url } = await upstreamCommit();
    const vendor = await vendorTree(`${url}\n`, { [VENDORED_PATH]: UPSTREAM_TEXT });
    expect(() => vendorMismatches(vendor, "unused")).toThrow("UPSTREAM");
  });
});
