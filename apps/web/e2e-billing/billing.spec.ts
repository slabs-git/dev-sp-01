import { expect, test } from "@playwright/test";
import { audit, signIn, signInAsAdmin } from "../e2e/helpers";

// Runs against a server in fake billing mode (BILLING_FAKE=1, see playwright.billing.config.ts):
// checkout completes on our own site through the same event handler Stripe's webhook uses.

const unique = () => `${Date.now()}${Math.floor(Math.random() * 1e6)}`;

test("a job seeker buys Plus from the pricing page", async ({ page }) => {
  await signIn(page, `plus-${unique()}@example.com`, "/pricing");
  await expect(page.getByRole("status")).toHaveCount(0);
  await page.getByRole("button", { name: "Get Plus" }).click();
  await expect(page.getByText("Test mode · no card is charged")).toBeVisible();
  await page.getByRole("button", { name: "Pay $9" }).click();
  await expect(page).toHaveURL(/\/account\?done=plus/);
  await expect(page.locator("#billing")).toContainText("Thanks! Plus is on.");
  await expect(page.locator("#billing")).toContainText("You’re on Plus.");
  await page.goto("/pricing");
  await expect(page.locator("#plan-plus").locator("..").locator("..")).toContainText("Your plan");
  expect(await audit(page)).toEqual([]);
});

test("candidate search and planning are locked until the company starts a trial", async ({
  page,
}) => {
  // A company of its own, so no earlier run's plan carries over.
  const id = unique();
  await signIn(page, `founder@billing-${id}.example`, "/employers");
  await page.getByRole("link", { name: "Claim your company" }).click();
  await page.getByLabel("Company name").fill(`Billing Co ${id}`);
  await page.getByRole("button", { name: "Create and claim" }).click();
  await page.waitForURL(/dashboard/);

  await page.goto("/employers/needs");
  await expect(page).toHaveURL(/\/employers\/billing\?.*feature=planning/);
  await expect(page.locator(".upgrade-callout")).toContainText("part of the Workforce plan");

  await page.goto("/employers/candidates");
  await expect(page).toHaveURL(/\/employers\/billing\?.*feature=candidates/);
  await expect(page.locator(".upgrade-callout")).toContainText("part of the Hire plan");
  expect(await audit(page)).toEqual([]);
  await page
    .locator("article", { has: page.getByRole("heading", { name: "Hire", exact: true }) })
    .getByRole("button", { name: "Start 14-day free trial" })
    .click();
  await page.getByRole("button", { name: "Start free trial" }).click();
  await expect(page).toHaveURL(/done=hire/);
  await expect(page.getByRole("status").first()).toContainText("You’re on Hire.");
  await page.goto("/employers/candidates");
  await expect(page.getByRole("heading", { level: 1, name: "Find candidates" })).toBeVisible();
  // Hire doesn't include planning.
  await page.goto("/employers/needs");
  await expect(page).toHaveURL(/feature=planning/);
});

test("a promotion is paid before review, and refunded when it's turned down", async ({
  page,
  browser,
}) => {
  const ctx = await browser.newContext({ baseURL: test.info().project.use.baseURL ?? "" });
  const employer = await ctx.newPage();
  await signIn(employer, `paypromo-${unique()}@sage.example`, "/employers/claim");
  await employer.getByRole("button", { name: "Claim Sage Payments" }).click();
  await employer.waitForURL(/dashboard/);
  await employer.getByRole("link", { name: "Promote a role" }).click();
  await expect(employer.getByText("14 days · $149")).toBeVisible();
  const headline = `Paid promo ${unique()} payments people trust`;
  await employer.getByLabel("Headline").fill(headline);
  await employer.getByLabel("Pitch").fill("Small team, real ownership, pay listed on every role.");
  await employer.getByRole("button", { name: "Continue to payment" }).click();
  await employer.getByRole("button", { name: "Pay $149" }).click();
  await expect(employer.getByRole("status")).toContainText("Paid, thank you.");
  await expect(employer.locator(".promo-row").filter({ hasText: headline })).toContainText(
    "In review",
  );

  await signInAsAdmin(page, "/admin?tab=promotions");
  const form = page.locator("form", {
    has: page.getByRole("button", { name: `Reject promotion: ${headline}` }),
  });
  await form.getByLabel("Note to the employer (needed to reject)").fill("Say what the role is.");
  await form.getByRole("button", { name: `Reject promotion: ${headline}` }).click();
  await expect(page.getByRole("status")).toHaveText(
    "Promotion not approved and refunded in full. The employer sees your note.",
  );

  await page.goto("/admin?tab=revenue");
  await expect(page.getByText("Monthly recurring revenue")).toBeVisible();
  await ctx.close();
});
