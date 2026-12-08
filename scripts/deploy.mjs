import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, realpathSync } from "node:fs";
import { basename, extname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { resolveConfig } from "vite";
import { JSON_MEDIA_TYPE, OCTET_STREAM_MEDIA_TYPE } from "../src/media-types.ts";
import { API_ROOT, NOW_PATH } from "../src/relay/paths.ts";
import { MAILBOX_BINDING } from "../src/worker/bindings.ts";
import { HEADERS_FILE, parseHeaders } from "./headers.ts";
import { buildRelayWorker, COMPATIBILITY_DATE, ROOT, WORKER_FILE } from "./relay-worker.mjs";

const WORKER_NAME = "wallet-proof";
const BUILT_HEADERS_FILE = basename(HEADERS_FILE);
const SCRIPT_PATH = `/workers/scripts/${WORKER_NAME}`;
const FALLBACK_PROBE_PATH = "/single-page-fallback-probe";
const HASH_CHARACTERS = 32;
const API_ORIGIN = "https://api.cloudflare.com/client/v4";
const MIGRATION_TAG = "v1";
const NOT_FOUND = 404;
const JSON_HEADERS = { "Content-Type": JSON_MEDIA_TYPE };
const BASE64_ENCODING = "base64";
const LIVE_CHECK_ATTEMPTS = 12;
const LIVE_CHECK_PAUSE_MS = 5000;
const CONTENT_TYPES = new Map([
  [".html", "text/html"],
  [".js", "text/javascript"],
  [".css", "text/css"],
  [".json", JSON_MEDIA_TYPE],
  [".map", JSON_MEDIA_TYPE],
  [".svg", "image/svg+xml"],
  [".png", "image/png"],
  [".ico", "image/x-icon"],
  [".txt", "text/plain"],
  [".woff2", "font/woff2"],
]);
const DEFAULT_CONTENT_TYPE = OCTET_STREAM_MEDIA_TYPE;

/**
 * @typedef {{ path: string; hash: string; size: number; contentType: string; content: Buffer }} SiteFile
 */

/**
 * Names a file by its bytes and its extension, so equal bytes with another media type differ.
 *
 * @param {Buffer} content
 * @param {string} extension
 */
export function hashOf(content, extension) {
  return createHash("sha256")
    .update(content.toString(BASE64_ENCODING))
    .update(extension)
    .digest("hex")
    .slice(0, HASH_CHARACTERS);
}

/** @param {string} path */
export function contentTypeOf(path) {
  return CONTENT_TYPES.get(extname(path)) ?? DEFAULT_CONTENT_TYPE;
}

/**
 * Every file of a built site as the Workers asset manifest names it (`/assets/app.js`), except
 * the `_headers` rules, which travel in the asset configuration.
 *
 * @param {string} directory
 * @returns {SiteFile[]}
 */
export function siteFiles(directory) {
  if (!existsSync(directory)) {
    throw new Error(`${directory} does not exist; run npm run build first`);
  }
  return readdirSync(directory, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name))
    .map((file) => relative(directory, file).split(sep).join("/"))
    .filter((path) => path !== BUILT_HEADERS_FILE)
    .sort()
    .map((path) => {
      const content = readFileSync(join(directory, path));
      return {
        path: `/${path}`,
        hash: hashOf(content, extname(path)),
        size: content.length,
        contentType: contentTypeOf(path),
        content,
      };
    });
}

/**
 * The `_headers` rules of a built site.
 *
 * @param {string} siteDirectory
 */
export function builtHeaderRules(siteDirectory) {
  return readFileSync(join(siteDirectory, BUILT_HEADERS_FILE), "utf8");
}

/** @param {SiteFile[]} files */
export function manifestOf(files) {
  return Object.fromEntries(files.map(({ path, hash, size }) => [path, { hash, size }]));
}

/**
 * The metadata part of a Worker upload. The first upload also creates the Durable Object class
 * as a SQLite one; later uploads must not repeat that migration.
 *
 * @param {{ mailboxClassName: string; assetsJwt: string; headerRules: string; firstUpload: boolean }} options
 */
export function scriptMetadata({ mailboxClassName, assetsJwt, headerRules, firstUpload }) {
  return {
    main_module: WORKER_FILE,
    compatibility_date: COMPATIBILITY_DATE,
    bindings: [
      { type: "durable_object_namespace", name: MAILBOX_BINDING, class_name: mailboxClassName },
    ],
    assets: {
      jwt: assetsJwt,
      config: {
        not_found_handling: "single-page-application",
        run_worker_first: [`${API_ROOT}/*`],
        _headers: headerRules,
      },
    },
    ...(firstUpload
      ? { migrations: { new_tag: MIGRATION_TAG, new_sqlite_classes: [mailboxClassName] } }
      : {}),
  };
}

/**
 * What a live site must show: the relay answers with a clock, and the pages carry every header
 * of `_headers`. Returns the problems found, none when the site is as built.
 *
 * @param {{ origin: string; headerRules: string; fetchUrl?: typeof fetch }} options
 * @returns {Promise<string[]>}
 */
export async function liveSiteProblems({ origin, headerRules, fetchUrl = fetch }) {
  const problems = [];
  const clock = await fetchUrl(`${origin}${NOW_PATH}`).catch(() => undefined);
  const body = clock?.ok ? await clock.json().catch(() => undefined) : undefined;
  if (typeof body?.now !== "number") {
    problems.push(`${NOW_PATH} did not answer with the relay clock`);
  }
  const page = await fetchUrl(`${origin}${FALLBACK_PROBE_PATH}`).catch(() => undefined);
  if (!page?.ok) {
    problems.push(`${FALLBACK_PROBE_PATH} did not serve the site`);
  }
  for (const [name, value] of Object.entries(parseHeaders(headerRules))) {
    if (page?.headers.get(name) !== value) {
      problems.push(`${FALLBACK_PROBE_PATH} lacks the ${name} header as built`);
    }
  }
  return problems;
}

/**
 * @param {string} token
 * @param {string} accountId
 * @param {typeof fetch} fetchUrl
 */
function cloudflareApi(token, accountId, fetchUrl) {
  /**
   * @param {string} path
   * @param {{ method?: string; body?: BodyInit; headers?: Record<string, string>; bearer?: string }} [options]
   */
  return async (path, { method = "GET", body, headers = {}, bearer } = {}) => {
    const response = await fetchUrl(`${API_ORIGIN}/accounts/${accountId}${path}`, {
      method,
      body,
      headers: { Authorization: `Bearer ${bearer ?? token}`, ...headers },
    });
    const envelope = await response.json().catch(() => ({}));
    if (!response.ok || envelope.success === false) {
      const reasons = (envelope.errors ?? []).map(
        (/** @type {{ message: string }} */ e) => e.message,
      );
      throw Object.assign(
        new Error(`${method} ${path}: HTTP ${response.status} ${reasons.join("; ")}`),
        { status: response.status },
      );
    }
    return envelope.result;
  };
}

/**
 * Uploads the files Cloudflare does not hold yet and returns the token that attaches the set.
 *
 * @param {ReturnType<typeof cloudflareApi>} api
 * @param {SiteFile[]} files
 */
async function uploadAssets(api, files) {
  const session = await api(`${SCRIPT_PATH}/assets-upload-session`, {
    method: "POST",
    headers: JSON_HEADERS,
    body: JSON.stringify({ manifest: manifestOf(files) }),
  });
  let completion = session.buckets.length === 0 ? session.jwt : undefined;
  for (const bucket of /** @type {string[][]} */ (session.buckets)) {
    const form = new FormData();
    for (const hash of bucket) {
      const file = files.find((candidate) => candidate.hash === hash);
      if (file === undefined) {
        throw new Error(`Cloudflare asked for unknown file ${hash}`);
      }
      form.append(
        hash,
        new Blob([file.content.toString(BASE64_ENCODING)], { type: file.contentType }),
        hash,
      );
    }
    const uploaded = await api(`/workers/assets/upload?${BASE64_ENCODING}=true`, {
      method: "POST",
      body: form,
      bearer: session.jwt,
    });
    completion = uploaded?.jwt ?? completion;
  }
  if (completion === undefined) {
    throw new Error("Cloudflare gave no completion token for the uploaded files");
  }
  return completion;
}

/** @param {(path: string) => Promise<unknown>} api */
export async function scriptExists(api) {
  try {
    await api(`${SCRIPT_PATH}/settings`);
    return true;
  } catch (error) {
    if (/** @type {{ status?: number }} */ (error).status === NOT_FOUND) {
      return false;
    }
    throw error;
  }
}

/** The directory `vite build` writes the site to. */
export async function builtSiteDirectory() {
  const config = await resolveConfig({ root: ROOT, logLevel: "silent" }, "build");
  return resolve(config.root, config.build.outDir);
}

/** @param {number} milliseconds */
const pause = (milliseconds) => new Promise((done) => setTimeout(done, milliseconds));

/**
 * Uploads the built site and the relay Worker, then checks the live site.
 *
 * @param {{ token: string; accountId: string; siteDirectory: string; fetchUrl?: typeof fetch; waitMs?: (milliseconds: number) => Promise<void> }} options
 * @returns {Promise<string>} the origin of the live site
 */
export async function deploy({
  token,
  accountId,
  siteDirectory,
  fetchUrl = fetch,
  waitMs = pause,
}) {
  const api = cloudflareApi(token, accountId, fetchUrl);
  const files = siteFiles(siteDirectory);
  const headerRules = builtHeaderRules(siteDirectory);
  const { bundle, mailboxClassName } = await buildRelayWorker();
  const firstUpload = !(await scriptExists(api));
  const assetsJwt = await uploadAssets(api, files);
  const form = new FormData();
  form.append(
    "metadata",
    new Blob(
      [JSON.stringify(scriptMetadata({ mailboxClassName, assetsJwt, headerRules, firstUpload }))],
      { type: JSON_MEDIA_TYPE },
    ),
  );
  form.append(
    WORKER_FILE,
    new Blob([bundle], { type: "application/javascript+module" }),
    WORKER_FILE,
  );
  await api(SCRIPT_PATH, { method: "PUT", body: form });
  await api(`${SCRIPT_PATH}/subdomain`, {
    method: "POST",
    headers: JSON_HEADERS,
    body: JSON.stringify({ enabled: true, previews_enabled: false }),
  });
  const { subdomain } = await api("/workers/subdomain");
  const origin = `https://${WORKER_NAME}.${subdomain}.workers.dev`;
  for (let attempt = 1; ; attempt += 1) {
    const problems = await liveSiteProblems({ origin, headerRules, fetchUrl });
    if (problems.length === 0) {
      return origin;
    }
    if (attempt === LIVE_CHECK_ATTEMPTS) {
      throw new Error(`The deployed site is not as built:\n${problems.join("\n")}`);
    }
    await waitMs(LIVE_CHECK_PAUSE_MS);
  }
}

const [, invokedScript, ...flags] = process.argv;
if (invokedScript && realpathSync(invokedScript) === fileURLToPath(import.meta.url)) {
  if (flags.includes("--dry-run")) {
    const files = siteFiles(await builtSiteDirectory());
    const { mailboxClassName } = await buildRelayWorker();
    const bytes = files.reduce((total, file) => total + file.size, 0);
    console.log(
      `Would deploy ${WORKER_NAME}: ${files.length} site files (${bytes} bytes), Durable Object ${mailboxClassName}.`,
    );
  } else {
    const { CLOUDFLARE_API_TOKEN: token, CLOUDFLARE_ACCOUNT_ID: accountId } = process.env;
    if (!token || !accountId) {
      throw new Error("Set CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID.");
    }
    console.log(
      `Live at ${await deploy({ token, accountId, siteDirectory: await builtSiteDirectory() })}`,
    );
  }
}
