import { defineConfig } from "vite";
import { readServedHeaders } from "./scripts/headers.ts";

export default defineConfig({
  preview: { headers: readServedHeaders(new URL("./", import.meta.url)) },
});
