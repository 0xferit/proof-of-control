import { defineConfig, devices } from "@playwright/test";

const PREVIEW_PORT = 4173;
const baseURL = `http://localhost:${PREVIEW_PORT}`;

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
