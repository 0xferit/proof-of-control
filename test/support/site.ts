export const PREVIEW_PORT = 4173;

const HOST = `localhost:${PREVIEW_PORT}`;

/** Where the preview server runs; the signed text names this host and origin. */
export const SITE = { host: HOST, origin: `http://${HOST}` };
