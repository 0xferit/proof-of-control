import { defineConfig, devices } from "@playwright/test";
import { PREVIEW_PORT, SITE } from "./test/support/site";

const baseURL = SITE.origin;

export default defineConfig({
  testDir: "test/e2e",
  forbidOnly: true,
  reporter: "list",
  use: { baseURL },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    command: `npx vite preview --port ${PREVIEW_PORT} --strictPort`,
    url: baseURL,
    reuseExistingServer: false,
  },
});
