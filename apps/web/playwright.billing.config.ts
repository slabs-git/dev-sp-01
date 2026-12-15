import { defineConfig, devices } from "@playwright/test";
import base, { E2E_SECRET, OUTBOX } from "./playwright.config";

/**
 * The paid flows, against a server in fake billing mode (no Stripe, no network). Kept apart from
 * the main suite, which runs with billing off so every feature stays open.
 */
const PORT = Number(process.env.BILLING_PORT ?? 3200);

export default defineConfig({
  ...base,
  testDir: "e2e-billing",
  use: {
    ...base.use,
    baseURL: `http://localhost:${PORT}`,
    storageState: {
      cookies: [],
      origins: [
        {
          origin: `http://localhost:${PORT}`,
          localStorage: [{ name: "samepath:cookie-notice-seen", value: "1" }],
        },
      ],
    },
  },
  projects: [{ name: "billing", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    command: `pnpm start --port ${String(PORT)}`,
    port: PORT,
    reuseExistingServer: false,
    stdout: "ignore",
    env: {
      ...(process.env as Record<string, string>),
      AUTH_SECRET: E2E_SECRET,
      RESEND_API_KEY: "",
      STRIPE_SECRET_KEY: "",
      BILLING_FAKE: "1",
      NEXT_PUBLIC_SITE_URL: `http://localhost:${String(PORT)}`,
      MAIL_OUTBOX_DIR: OUTBOX,
      RATE_LIMIT_SIGNINPERIP: "100000",
    },
  },
});
