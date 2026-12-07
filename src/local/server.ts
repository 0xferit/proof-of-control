import { createServer, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { JSON_MEDIA_TYPE } from "../media-types";
import { LOCAL_HOST, LOCAL_PORT, LOCAL_SITE } from "../protocol/sites";
import { API_ROOT } from "../relay/paths";
import { LOCAL_ABOUT_PATH, type LocalAbout } from "./about";

export type SiteFile = { path: string; contentType: string; content: Uint8Array };

export type LocalAppOptions = {
  files: SiteFile[];
  headers: Record<string, string>;
  about: LocalAbout;
  port?: number;
};

export type LocalApp = { url: string; close(): Promise<void> };

const INDEX_PATH = "/index.html";
const HTTP_OK = 200;
const HTTP_NOT_FOUND = 404;
const ADDRESS_IN_USE = "EADDRINUSE";
const QUERY_MARKER = "?";

export function isRelayPath(path: string): boolean {
  return path === API_ROOT || path.startsWith(`${API_ROOT}/`);
}

/**
 * Serves the site files on the loopback address, on `LOCAL_PORT` unless `port` says otherwise, as
 * Cloudflare serves them: the site headers on every reply and `index.html` for page paths. The
 * about path and the relay paths come first: the relay paths get 404, since local mode never uses
 * the relay. Rejects when the port is in use, naming it, and never moves to another port, because
 * the signed text names the site.
 */
export function serveLocalApp({
  files,
  headers,
  about,
  port = LOCAL_PORT,
}: LocalAppOptions): Promise<LocalApp> {
  const byPath = new Map(files.map((file) => [file.path, file]));
  const index = byPath.get(INDEX_PATH);
  if (index === undefined) {
    return Promise.reject(new Error(`The site files have no ${INDEX_PATH}.`));
  }
  const reply = (
    response: ServerResponse,
    status: number,
    type: string,
    body: Uint8Array | string,
  ) => {
    response.writeHead(status, { ...headers, "Content-Type": type });
    response.end(body);
  };
  const server = createServer((request, response) => {
    const [path = INDEX_PATH] = (request.url ?? INDEX_PATH).split(QUERY_MARKER);
    const file = byPath.get(path) ?? index;
    if (path === LOCAL_ABOUT_PATH) {
      reply(response, HTTP_OK, JSON_MEDIA_TYPE, JSON.stringify(about));
    } else if (isRelayPath(path)) {
      reply(response, HTTP_NOT_FOUND, JSON_MEDIA_TYPE, "{}");
    } else {
      reply(response, HTTP_OK, file.contentType, file.content);
    }
  });
  return new Promise((resolve, reject) => {
    server.once("error", (error: NodeJS.ErrnoException) => {
      reject(
        error.code === ADDRESS_IN_USE
          ? new Error(`Port ${port} is in use. Stop the program using it and start this app again.`)
          : error,
      );
    });
    server.listen(port, LOCAL_HOST, () => {
      const url = new URL(LOCAL_SITE.origin);
      url.port = String((server.address() as AddressInfo).port);
      resolve({
        url: url.origin,
        close: () => new Promise((done) => server.close(() => done())),
      });
    });
  });
}
