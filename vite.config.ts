import { defineConfig } from "vite";
import { readServedHeaders } from "./scripts/headers.ts";
import { API_ROOT } from "./src/relay/contract.ts";
import { APP_NAME } from "./src/ui/brand.ts";
import { RELAY_URL_ENV } from "./test/support/site.ts";

const relayUrl = process.env[RELAY_URL_ENV];

export default defineConfig({
  plugins: [
    {
      name: "app-name",
      transformIndexHtml: () => [{ tag: "title", children: APP_NAME, injectTo: "head" }],
    },
  ],
  preview: {
    headers: readServedHeaders(new URL("./", import.meta.url)),
    proxy: relayUrl ? { [API_ROOT]: { target: relayUrl } } : undefined,
  },
});
