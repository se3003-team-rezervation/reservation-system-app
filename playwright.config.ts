import { defineConfig, devices } from "@playwright/test";

const PORT = Number(process.env.PLAYWRIGHT_PORT || 3210);
const BASE_URL = process.env.PLAYWRIGHT_BASE_URL || `http://127.0.0.1:${PORT}`;
const DATABASE_URL =
  process.env.DATABASE_URL || "postgresql://localhost:5432/dormdine_test";
const STAFF_PIN = process.env.STAFF_PIN || "8426";
const SESSION_SECRET =
  process.env.SESSION_SECRET || "dormdine-playwright-session-secret-2026";
const TEST_NOW_ISO =
  process.env.DORMDINE_NOW_ISO || "2026-12-10T10:00:00+03:00";

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  workers: 1,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: BASE_URL,
    trace: "on-first-retry",
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
    },
  ],
  webServer: process.env.PLAYWRIGHT_BASE_URL
    ? undefined
    : {
        command: `npx next start -H 127.0.0.1 -p ${PORT}`,
        port: PORT,
        reuseExistingServer: false,
        timeout: 120_000,
        env: {
          ...process.env,
          DATABASE_URL,
          DORMDINE_STORAGE: "postgres",
          STAFF_PIN,
          SESSION_SECRET,
          DORMDINE_ALLOW_TEST_CLOCK: "1",
          DORMDINE_NOW_ISO: TEST_NOW_ISO,
        },
      },
});
