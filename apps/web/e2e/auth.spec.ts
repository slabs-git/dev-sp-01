import { expect, test } from "@playwright/test";
import { freshEmail, magicLinkFor, signIn, audit } from "./helpers";

test("the account page asks you to sign in first, and comes back after", async ({ page }, info) => {
  await page.goto("/account");
  await expect(page).toHaveURL(/\/signin\?next=(%2F|\/)account$/);
  const email = freshEmail(info);
  await signIn(page, email);
  await expect(page).toHaveURL(/\/account$/);
  await expect(page.getByText(`Signed in as ${email}`)).toBeVisible();
  // Signed-in navigation: the header on wide screens, the tab bar on phones.
  await expect(
    page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Profile" }),
  ).toBeVisible();
});

test("an invalid email gets a clear error", async ({ page }) => {
  await page.goto("/signin");
  await page.getByLabel("Email").fill("not-an-email@");
  // Bypass the browser's own check to exercise the server's.
  // The sign-in form, not the header's job search.
  await page
    .locator("form", { has: page.getByLabel("Email") })
    .evaluate((f) => f.setAttribute("novalidate", ""));
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  await expect(page.getByText("Enter an email address, like you@example.com.")).toBeVisible();
  await expect(page.getByLabel("Email")).toHaveAttribute("aria-invalid", "true");
});

test("a magic link works once", async ({ page, browser }, info) => {
  const email = freshEmail(info);
  await page.goto("/signin");
  await page.getByLabel("Email").fill(email);
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  const link = await magicLinkFor(email);
  await page.goto(link);
  await expect(page).toHaveURL(/\/account$/);
  const other = await browser.newPage();
  await other.goto(link);
  await expect(other.getByText("That link has expired or was already used.")).toBeVisible();
  await other.close();
});

test("sign-in never redirects off-site", async ({ page }) => {
  await page.goto("/signin?next=//evil.example");
  await expect(page.locator('input[name="next"]').first()).toHaveValue("/account");
  await page.goto("/signin?next=https://evil.example");
  await expect(page.locator('input[name="next"]').first()).toHaveValue("/account");
});

test("you can download your data and sign out", async ({ page }, info) => {
  const email = freshEmail(info);
  await signIn(page, email);
  const res = await page.request.get("/account/export");
  expect(res.status()).toBe(200);
  expect(res.headers()["content-disposition"]).toMatch(/attachment; filename="samepath-data-/);
  const data = (await res.json()) as {
    user: { email: string };
    signInMethods: string[];
    savedJobs: unknown[];
  };
  expect(data.user.email).toBe(email);
  expect(data.signInMethods).toEqual(["email"]);
  expect(data.savedJobs).toEqual([]);
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByRole("link", { name: "Sign in" })).toBeVisible();
  expect((await page.request.get("/account/export")).status()).toBe(401);
});

test("deleting your account removes it", async ({ page }, info) => {
  const email = freshEmail(info);
  await signIn(page, email);
  // The confirmation box is required.
  await page.getByRole("button", { name: "Delete my account" }).click();
  await expect(page).toHaveURL(/\/account$/);
  await page.getByLabel("I understand this deletes my account for good").check();
  await page.getByRole("button", { name: "Delete my account" }).click();
  await expect(page).toHaveURL(/\/\?deleted=1$/);
  await expect(page.getByRole("link", { name: "Sign in" })).toBeVisible();
  await page.goto("/account");
  await expect(page).toHaveURL(/\/signin/);
});

for (const colorScheme of ["light", "dark"] as const) {
  test.describe(`${colorScheme} theme accessibility`, () => {
    test.use({ colorScheme });
    for (const path of ["/signin", "/signin?error=email", "/signin/check-email"]) {
      test(`${path} has no WCAG 2.2 AA violations`, async ({ page }) => {
        await page.goto(path);
        expect(await audit(page)).toEqual([]);
      });
    }
    test("/account has no WCAG 2.2 AA violations", async ({ page }, info) => {
      await signIn(page, freshEmail(info));
      await expect(page.getByRole("heading", { level: 1 })).toHaveText("Your account");
      expect(await audit(page)).toEqual([]);
    });
  });
}
