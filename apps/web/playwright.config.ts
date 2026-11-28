import { defineConfig, devices } from "@playwright/test";
import { fileURLToPath } from "node:url";

const PORT = Number(process.env.PORT ?? 3100);
/** Magic-link emails land here during tests (no RESEND_API_KEY), and auth.spec reads them. */
export const OUTBOX = fileURLToPath(new URL("./.data/e2e-outbox", import.meta.url));
/** Signs sessions and unsubscribe links for the test server. Never used outside e2e. */
export const E2E_SECRET =
  process.env.AUTH_SECRET ?? "e2e-only-secret-not-for-production-0123456789";

export default defineConfig({
  testDir: "e2e",
  globalSetup: "./e2e/global-setup.ts",
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["github"], ["list"]] : "list",
  use: { baseURL: `http://localhost:${PORT}`, trace: "off" },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"] }, testIgnore: /admin\.spec\.ts/ },
    { name: "mobile", use: { ...devices["Pixel 7"] }, testIgnore: /admin\.spec\.ts/ },
    // Admin tests approve posts and change listings, which would shift the counts other specs
    // assert, so they run once the rest have finished.
    {
      name: "admin",
      use: { ...devices["Desktop Chrome"] },
      testMatch: /admin\.spec\.ts/,
      dependencies: ["desktop", "mobile"],
    },
  ],
  webServer: {
    command: `pnpm start --port ${PORT}`,
    port: PORT,
    reuseExistingServer: !process.env.CI,
    stdout: process.env.E2E_SERVER_LOGS ? "pipe" : "ignore",
    env: {
      ...(process.env as Record<string, string>),
      AUTH_SECRET: E2E_SECRET,
      RESEND_API_KEY: "",
      MAIL_OUTBOX_DIR: OUTBOX,
    },
  },
});
