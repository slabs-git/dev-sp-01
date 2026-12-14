import { audit } from "./helpers";
import { expect, test } from "@playwright/test";

// e2e runs with billing off (no Stripe key, no BILLING_FAKE): nothing is for sale and every
// feature stays open. The paid flows are covered by packages/billing's tests.

test("the pricing page lists every plan and says payments aren't on yet", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("contentinfo").getByRole("link", { name: "Pricing" }).click();
  await expect(page).toHaveURL(/\/pricing$/);
  await expect(page.getByRole("heading", { level: 1, name: "Pricing" })).toBeVisible();
  await expect(page.getByRole("status")).toContainText("Payments aren’t switched on yet");
  for (const plan of [
    "Free",
    "Plus",
    "Developer API",
    "Hire",
    "Workforce",
    "Home page promotion",
  ]) {
    await expect(page.getByRole("heading", { level: 3, name: plan, exact: true })).toBeVisible();
  }
  await expect(page.getByRole("button", { name: "Payments open soon" }).first()).toBeDisabled();
  expect(await audit(page)).toEqual([]);
});

test("the billing webhook refuses requests while it isn't set up", async ({ request }) => {
  const res = await request.post("/api/billing/webhook", { data: "{}" });
  expect(res.status()).toBe(503);
  expect((await request.post("/api/billing/fake", { form: { token: "x" } })).status()).toBe(404);
  expect((await request.get("/billing/checkout?token=x")).status()).toBe(404);
});
