import { defineConfig, devices } from "@playwright/test";
import { LOCAL_ABOUT_PATH } from "./src/local/about";
import { LOCAL_SITE } from "./src/protocol/sites";
import { NOW_PATH } from "./src/relay/contract";
import {
  PREVIEW_PORT,
  RELAY_ORIGIN,
  RELAY_PREVIEW_PORT,
  RELAY_SITE,
  RELAY_URL_ENV,
  SITE,
} from "./test/support/site";
import { LOCAL_FILE, LOCAL_OUT_DIR } from "./vite.local.config";

const RELAY_SHUTDOWN_GRACE_MS = 5000;

const preview = (port: number, origin: string, env: Record<string, string> = {}) => ({
  command: `npx vite preview --port ${port} --strictPort`,
  url: origin,
  reuseExistingServer: false,
  env,
});

export default defineConfig({
  testDir: "test/e2e",
  forbidOnly: true,
  reporter: "list",
  projects: [
    {
      name: "answer-file",
      testMatch: "answer-file.spec.ts",
      use: { ...devices["Desktop Chrome"], baseURL: SITE.origin },
    },
    {
      name: "relay",
      testMatch: ["relay.spec.ts", "signer-zk.spec.ts"],
      use: { ...devices["Desktop Chrome"], baseURL: RELAY_SITE.origin },
    },
    {
      name: "local",
      testMatch: "local.spec.ts",
      use: { ...devices["Desktop Chrome"], baseURL: LOCAL_SITE.origin },
    },
  ],
  webServer: [
    preview(PREVIEW_PORT, SITE.origin),
    preview(RELAY_PREVIEW_PORT, RELAY_SITE.origin, { [RELAY_URL_ENV]: RELAY_ORIGIN }),
    {
      command: `node scripts/serve-relay.mjs ${RELAY_ORIGIN}`,
      url: `${RELAY_ORIGIN}${NOW_PATH}`,
      reuseExistingServer: false,
      gracefulShutdown: { signal: "SIGTERM", timeout: RELAY_SHUTDOWN_GRACE_MS },
    },
    {
      command: `node ${LOCAL_OUT_DIR}/${LOCAL_FILE}`,
      url: `${LOCAL_SITE.origin}${LOCAL_ABOUT_PATH}`,
      reuseExistingServer: false,
    },
  ],
});
