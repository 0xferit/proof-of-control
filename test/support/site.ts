export const PREVIEW_PORT = 4173;

const HOST = `localhost:${PREVIEW_PORT}`;

/** Where the preview server runs; the signed text names this host and origin. */
export const SITE = { host: HOST, origin: `http://${HOST}` };

export const RELAY_PREVIEW_PORT = 4174;

export const RELAY_PORT = 8788;

const RELAY_HOST = `localhost:${RELAY_PREVIEW_PORT}`;

export const RELAY_SITE = { host: RELAY_HOST, origin: `http://${RELAY_HOST}` };

const RELAY_LOOPBACK = "127.0.0.1";

export const RELAY_ORIGIN = `http://${RELAY_LOOPBACK}:${RELAY_PORT}`;

/** The environment variable that tells the preview server where to forward the relay paths. */
export const RELAY_URL_ENV = "RELAY_URL";
