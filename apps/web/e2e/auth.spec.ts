import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { OUTBOX } from "../playwright.config";

const WCAG = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

/** A fresh address per test and project, so parallel workers never read each other's mail. */
const freshEmail = (info: { project: { name: string }; title: string }) =>
  `e2e-${info.project.name}-${info.title.replace(/\W+/g, "-").slice(0, 30)}-${Date.now()}@example.com`.toLowerCase();

async function magicLinkFor(email: string): Promise<string> {
  for (let attempt = 0; attempt < 40; attempt++) {
    const files = await readdir(OUTBOX).catch(() => [] as string[]);
    for (const f of files.sort().reverse()) {
      const mail = JSON.parse(await readFile(join(OUTBOX, f), "utf8")) as {
        to: string;
        text: string;
      };
      if (mail.to === email) return mail.text.match(/https?:\/\/\S+/)![0];
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`no magic link for ${email}`);
}

async function signIn(page: Page, email: string, next = "/account") {
  await page.goto(`/signin?next=${encodeURIComponent(next)}`);
  await page.getByLabel("Email").fill(email);
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  await expect(page.getByRole("heading", { name: "Check your inbox" })).toBeVisible();
  await page.goto(await magicLinkFor(email));
}

test("the account page asks you to sign in first, and comes back after", async ({ page }, info) => {
  await page.goto("/account");
  await expect(page).toHaveURL(/\/signin\?next=(%2F|\/)account$/);
  const email = freshEmail(info);
  await signIn(page, email);
  await expect(page).toHaveURL(/\/account$/);
  await expect(page.getByText(`Signed in as ${email}`)).toBeVisible();
  await expect(
    page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Account" }),
  ).toBeVisible();
});

test("an invalid email gets a clear error", async ({ page }) => {
  await page.goto("/signin");
  await page.getByLabel("Email").fill("not-an-email@");
  // Bypass the browser's own check to exercise the server's.
  await page
    .locator("form")
    .first()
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
        expect((await new AxeBuilder({ page }).withTags(WCAG).analyze()).violations).toEqual([]);
      });
    }
    test("/account has no WCAG 2.2 AA violations", async ({ page }, info) => {
      await signIn(page, freshEmail(info));
      await expect(page.getByRole("heading", { level: 1 })).toHaveText("Your account");
      expect((await new AxeBuilder({ page }).withTags(WCAG).analyze()).violations).toEqual([]);
    });
  });
}
