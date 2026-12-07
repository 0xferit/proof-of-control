import { createServer, type Server } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { LOCAL_ABOUT_PATH } from "../../src/local/about";
import { serveLocalApp } from "../../src/local/server";
import { LOCAL_HOST } from "../../src/protocol/sites";
import { NOW_PATH } from "../../src/relay/paths";

const textEncoder = new TextEncoder();
const INDEX = "<!doctype html><title>Wallet Proof</title>";
const SCRIPT = "console.log('app');";
const EPHEMERAL_PORT = 0;
const HTTP_OK = 200;
const HTTP_NOT_FOUND = 404;

const indexFile = {
  path: "/index.html",
  contentType: "text/html",
  content: textEncoder.encode(INDEX),
};
const scriptFile = {
  path: "/assets/app.js",
  contentType: "text/javascript",
  content: textEncoder.encode(SCRIPT),
};

const site = {
  files: [indexFile, scriptFile],
  headers: { "X-Frame-Options": "DENY" },
  about: { version: "0.0.0-test", sha256: "00" },
};

const cleanups: (() => Promise<void>)[] = [];
afterEach(async () => {
  await Promise.all(cleanups.splice(0).map((cleanup) => cleanup()));
});

async function started() {
  const app = await serveLocalApp({ ...site, port: EPHEMERAL_PORT });
  cleanups.push(app.close);
  return app;
}

function occupiedPort(): Promise<number> {
  const blocker: Server = createServer();
  return new Promise((resolve) => {
    blocker.listen(EPHEMERAL_PORT, LOCAL_HOST, () => {
      cleanups.push(() => new Promise((done) => blocker.close(() => done())));
      const address = blocker.address();
      resolve(typeof address === "object" && address !== null ? address.port : EPHEMERAL_PORT);
    });
  });
}

describe("serveLocalApp", () => {
  it("serves a page path as index.html with the site headers", async () => {
    const app = await started();
    const page = await fetch(`${app.url}/sign`);
    expect(page.status).toBe(HTTP_OK);
    expect(await page.text()).toBe(INDEX);
    expect(page.headers.get("x-frame-options")).toBe("DENY");
    const asset = await fetch(`${app.url}${scriptFile.path}`);
    expect(asset.headers.get("content-type")).toBe(scriptFile.contentType);
    expect(await asset.text()).toBe(SCRIPT);
  });

  it("answers the relay paths with 404", async () => {
    const app = await started();
    expect((await fetch(`${app.url}${NOW_PATH}`)).status).toBe(HTTP_NOT_FOUND);
  });

  it("keeps serving after a request target that is not a plain path", async () => {
    const app = await started();
    expect((await fetch(`${app.url}//`)).status).toBe(HTTP_OK);
    expect(await (await fetch(`${app.url}/sign`)).text()).toBe(INDEX);
  });

  it("reports its version and hash at the about path", async () => {
    const app = await started();
    expect(await (await fetch(`${app.url}${LOCAL_ABOUT_PATH}`)).json()).toEqual(site.about);
  });

  it("refuses a site without index.html", async () => {
    await expect(
      serveLocalApp({ ...site, files: [scriptFile], port: EPHEMERAL_PORT }),
    ).rejects.toThrow(indexFile.path);
  });

  it("refuses a busy port and names it", async () => {
    const port = await occupiedPort();
    await expect(serveLocalApp({ ...site, port })).rejects.toThrow(`Port ${port} is in use`);
  });
});
