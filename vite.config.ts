import { defineConfig } from "vite";
import { readServedHeaders } from "./scripts/headers.ts";
import { APP_NAME } from "./src/ui/brand.ts";

export default defineConfig({
  plugins: [
    {
      name: "app-name",
      transformIndexHtml: () => [{ tag: "title", children: APP_NAME, injectTo: "head" }],
    },
  ],
  preview: { headers: readServedHeaders(new URL("./", import.meta.url)) },
});
