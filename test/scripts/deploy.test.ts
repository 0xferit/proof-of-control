import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  deploy,
  liveSiteProblems,
  manifestOf,
  scriptExists,
  scriptMetadata,
  siteFiles,
} from "../../scripts/deploy.mjs";

const NOT_FOUND = 404;
const HEADER_RULES = "/*\n  X-Test: one\n";
const HASH_CHARACTERS = 32;
const directories: string[] = [];

function site(files: Record<string, string>): string {
  const directory = mkdtempSync(join(tmpdir(), "site-"));
  directories.push(directory);
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(join(directory, path, ".."), { recursive: true });
    writeFileSync(join(directory, path), content);
  }
  return directory;
}

afterEach(() => {
  for (const directory of directories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

describe("siteFiles", () => {
  it("names each file by its site path and leaves the header rules out", () => {
    const files = siteFiles(
      site({ "index.html": "<p>", "assets/app.js": "run()", _headers: HEADER_RULES }),
    );
    expect(files.map((file) => file.path)).toEqual(["/assets/app.js", "/index.html"]);
    expect(files.map((file) => file.contentType)).toEqual(["text/javascript", "text/html"]);
    expect(manifestOf(files)["/index.html"]).toEqual({
      hash: expect.stringMatching(new RegExp(`^[0-9a-f]{${HASH_CHARACTERS}}$`)),
      size: 3,
    });
  });

  it("tells equal bytes apart when their media types differ", () => {
    const files = siteFiles(site({ "a.txt": "{}", "b.json": "{}" }));
    expect(files.map((file) => file.path)).toEqual(["/a.txt", "/b.json"]);
    expect(new Set(files.map((file) => file.hash)).size).toBe(2);
  });

  it("asks for a build when the site directory is missing", () => {
    expect(() => siteFiles(join(tmpdir(), "no-such-site"))).toThrow("run npm run build first");
  });

  it("gives equal content one hash and different content another", () => {
    const files = siteFiles(site({ "a.txt": "same", "b.txt": "same", "c.txt": "other" }));
    expect(files.map((file) => file.path)).toEqual(["/a.txt", "/b.txt", "/c.txt"]);
    const [first, second, third] = files.map((file) => file.hash);
    expect(first).toBe(second);
    expect(first).not.toBe(third);
  });
});

describe("scriptMetadata", () => {
  const options = { mailboxClassName: "Mailbox", assetsJwt: "token", headerRules: HEADER_RULES };

  it("creates the Durable Object class on the first upload only", () => {
    expect(scriptMetadata({ ...options, firstUpload: true }).migrations).toEqual({
      new_tag: "v1",
      new_sqlite_classes: ["Mailbox"],
    });
    expect(scriptMetadata({ ...options, firstUpload: false })).not.toHaveProperty("migrations");
  });

  it("runs the Worker first for the relay path and sends the header rules", () => {
    const { assets } = scriptMetadata({ ...options, firstUpload: false });
    expect(assets.config.run_worker_first).toEqual(["/api/*"]);
    expect(assets.config._headers).toBe(HEADER_RULES);
  });
});

describe("liveSiteProblems", () => {
  const origin = "https://example.test";
  const answer = (headers: Record<string, string>, body: unknown = { now: 1 }) =>
    ((url: string) =>
      Promise.resolve(
        url.endsWith("/now") ? Response.json(body) : new Response("<p>", { headers }),
      )) as unknown as typeof fetch;

  it("accepts a site that answers with a clock and carries every header", async () => {
    const problems = await liveSiteProblems({
      origin,
      headerRules: HEADER_RULES,
      fetchUrl: answer({ "X-Test": "one" }),
    });
    expect(problems).toEqual([]);
  });

  it("names a missing header and a relay that does not answer with a clock", async () => {
    const problems = await liveSiteProblems({
      origin,
      headerRules: HEADER_RULES,
      fetchUrl: answer({}, { error: true }),
    });
    expect(problems).toEqual([
      "/api/v1/now did not answer with the relay clock",
      "/single-page-fallback-probe lacks the X-Test header as built",
    ]);
  });

  it("reports an unreachable host instead of throwing", async () => {
    const problems = await liveSiteProblems({
      origin,
      headerRules: HEADER_RULES,
      fetchUrl: (() => Promise.reject(new Error("down"))) as unknown as typeof fetch,
    });
    expect(problems).toContain("/single-page-fallback-probe did not serve the site");
  });
});

describe("scriptExists", () => {
  const refusal = (status: number) => () =>
    Promise.reject(Object.assign(new Error("refused"), { status }));
  const FORBIDDEN = 403;

  it("finds a Worker that is already uploaded", async () => {
    expect(await scriptExists(() => Promise.resolve({}))).toBe(true);
  });

  it("takes a missing Worker as the first upload", async () => {
    expect(await scriptExists(refusal(NOT_FOUND))).toBe(false);
  });

  it("stops on an authorization denial instead of treating the Worker as new", async () => {
    await expect(scriptExists(refusal(FORBIDDEN))).rejects.toThrow("refused");
  });
});

describe("deploy", () => {
  const ACCOUNT = "account-id";
  const UPLOAD_TOKEN = "upload-token";
  const COMPLETION_TOKEN = "completion-token";
  const HTTP_OK = 200;
  const HTTP_ERROR_STATUS = 400;

  type Call = { method: string; path: string; authorization: string | null; body: BodyInit | null };

  function fakeCloudflare(options: {
    existingWorker: boolean;
    askFor?: string[];
    withoutCompletionToken?: boolean;
    liveHeaders?: Record<string, string>;
  }) {
    const calls: Call[] = [];
    const respond = (result: unknown, status = HTTP_OK) =>
      Response.json(
        { success: status < HTTP_ERROR_STATUS, errors: [{ message: "refused" }], result },
        { status },
      );
    const fetchUrl = (async (url: string, init: RequestInit = {}) => {
      const { pathname, host } = new URL(url);
      const path = pathname.replace(`/client/v4/accounts/${ACCOUNT}`, "");
      const authorization = new Headers(init.headers).get("Authorization");
      calls.push({ method: init.method ?? "GET", path, authorization, body: init.body ?? null });
      if (host !== "api.cloudflare.com") {
        return path === "/api/v1/now"
          ? Response.json({ now: 1 })
          : new Response("<p>", { headers: options.liveHeaders ?? { "X-Test": "one" } });
      }
      if (path.endsWith("/settings")) {
        return options.existingWorker ? respond({}) : respond(null, NOT_FOUND);
      }
      if (path.endsWith("/assets-upload-session")) {
        const { manifest } = JSON.parse(String(init.body));
        const hashes = Object.values<{ hash: string }>(manifest).map((entry) => entry.hash);
        return respond({ jwt: UPLOAD_TOKEN, buckets: [options.askFor ?? hashes] });
      }
      if (path.startsWith("/workers/assets/upload")) {
        return respond(options.withoutCompletionToken ? {} : { jwt: COMPLETION_TOKEN });
      }
      if (path === "/workers/subdomain") {
        return respond({ subdomain: "team" });
      }
      return respond({});
    }) as unknown as typeof fetch;
    return { calls, fetchUrl };
  }

  const callMatching = (cloud: { calls: Call[] }, match: (call: Call) => boolean): Call => {
    const call = cloud.calls.find(match);
    if (call === undefined) {
      throw new Error("the expected Cloudflare call was not made");
    }
    return call;
  };

  const run = (directory: string, cloud: ReturnType<typeof fakeCloudflare>) =>
    deploy({
      token: "api-token",
      accountId: ACCOUNT,
      siteDirectory: directory,
      fetchUrl: cloud.fetchUrl,
      waitMs: () => Promise.resolve(),
    });

  const builtSite = () =>
    site({ "index.html": "<p>", "assets/app.js": "run()", _headers: HEADER_RULES });

  it("uploads the files, attaches them to the first Worker upload and returns the live origin", async () => {
    const cloud = fakeCloudflare({ existingWorker: false });
    expect(await run(builtSite(), cloud)).toBe("https://wallet-proof.team.workers.dev");

    const upload = callMatching(cloud, (call) => call.path.startsWith("/workers/assets/upload"));
    expect(upload.authorization).toBe(`Bearer ${UPLOAD_TOKEN}`);
    const parts = [...(upload.body as FormData).entries()];
    expect(parts).toHaveLength(2);
    expect(await Promise.all(parts.map(([, part]) => (part as Blob).text()))).toContain(
      Buffer.from("run()").toString("base64"),
    );

    const script = callMatching(cloud, (call) => call.method === "PUT");
    expect(script.authorization).toBe("Bearer api-token");
    const form = script.body as FormData;
    const metadata = JSON.parse(await (form.get("metadata") as Blob).text());
    expect(metadata.assets.jwt).toBe(COMPLETION_TOKEN);
    expect(metadata.migrations.new_sqlite_classes).toEqual(["Mailbox"]);
    expect(metadata.assets.config._headers).toBe(HEADER_RULES);
    expect(await (form.get("worker.js") as Blob).text()).toContain("Mailbox");
  });

  it("leaves the migration out when the Worker already exists", async () => {
    const cloud = fakeCloudflare({ existingWorker: true });
    await run(builtSite(), cloud);
    const form = callMatching(cloud, (call) => call.method === "PUT").body as FormData;
    expect(JSON.parse(await (form.get("metadata") as Blob).text())).not.toHaveProperty(
      "migrations",
    );
  });

  it("refuses to upload a file Cloudflare asks for that is not in the site", async () => {
    const cloud = fakeCloudflare({ existingWorker: false, askFor: ["f".repeat(HASH_CHARACTERS)] });
    await expect(run(builtSite(), cloud)).rejects.toThrow("unknown file");
    expect(cloud.calls.some((call) => call.method === "PUT")).toBe(false);
  });

  it("stops when Cloudflare completes the upload without a completion token", async () => {
    const cloud = fakeCloudflare({ existingWorker: false, withoutCompletionToken: true });
    await expect(run(builtSite(), cloud)).rejects.toThrow("no completion token");
    expect(cloud.calls.some((call) => call.method === "PUT")).toBe(false);
  });

  it("fails the deploy when the live site stays different from the build", async () => {
    const cloud = fakeCloudflare({ existingWorker: false, liveHeaders: {} });
    await expect(run(builtSite(), cloud)).rejects.toThrow("The deployed site is not as built");
  });
});
