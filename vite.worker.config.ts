import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

export const WORKER_CONFIG_FILE = fileURLToPath(import.meta.url);
export const WORKER_OUT_DIR = "node_modules/.relay-worker";
export const WORKER_FILE = "worker.js";

export default defineConfig({
  publicDir: false,
  build: {
    ssr: "src/worker/index.ts",
    outDir: WORKER_OUT_DIR,
    emptyOutDir: true,
    rollupOptions: {
      external: ["cloudflare:workers"],
      output: { entryFileNames: WORKER_FILE },
    },
  },
  ssr: { target: "webworker", noExternal: true },
});
