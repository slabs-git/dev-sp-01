import { expect, test } from "@playwright/test";
import { audit, freshEmail, magicLinkFor, withDb } from "./helpers";

async function openJob(page: import("@playwright/test").Page, title: string) {
  await page.goto(`/jobs?q=${encodeURIComponent(title)}`);
  await page.getByRole("link", { name: title, exact: true }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(title);
}

test("anyone can report a job, and the report reaches the admin queue", async ({ page }) => {
  await openJob(page, "iOS Engineer");
  const jobId = new URL(page.url()).pathname.split("/")[2]!;
  await page.getByText("Report this job").click();
  await page.getByLabel("The pay shown is wrong").check();
  const detail = `Careers page says $10K more ${Date.now()}`;
  await page.getByLabel("Details (optional)").fill(detail);
  await page.getByRole("button", { name: "Send report" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Thanks." })).toHaveText(
    "Thanks. We review every report, usually within a day.",
  );
  const rows = await withDb(async (db) => {
    const { reports } = await import("@samepath/db");
    const { eq } = await import("drizzle-orm");
    return db.select().from(reports).where(eq(reports.details, detail));
  });
  expect(rows).toEqual([
    expect.objectContaining({ jobId, reason: "wrong_pay", status: "open", reporterId: null }),
  ]);
});

test("sign-in links are limited per address", async ({ page }, info) => {
  const email = freshEmail(info);
  for (let i = 0; i < 5; i++) {
    await page.goto("/signin");
    await page.getByLabel("Email").fill(email);
    await page.getByRole("button", { name: "Email me a sign-in link" }).click();
    await expect(page.getByRole("heading", { name: "Check your inbox" })).toBeVisible();
  }
  await page.goto("/signin");
  await page.getByLabel("Email").fill(email);
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  await expect(page.getByText("That’s a lot of sign-in links in a short time.")).toBeVisible();
  // The links already sent still work.
  await page.goto(await magicLinkFor(email));
  await expect(page).toHaveURL(/\/account$/);
});

test("privacy and terms drafts are linked from every page and flagged for review", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("contentinfo").getByRole("link", { name: "Privacy" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Privacy policy");
  await expect(page.getByRole("note")).toContainText("Draft for legal review.");
  await expect(page.locator("#cookies")).toHaveText("Cookies");
  await page.getByRole("contentinfo").getByRole("link", { name: "Terms" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Terms of service");
  await expect(page.getByRole("heading", { name: "For employers" })).toBeVisible();
});

test.describe("cookie notice", () => {
  test.use({ storageState: { cookies: [], origins: [] } });
  test("shows once and remembers the dismissal", async ({ page }) => {
    await page.goto("/");
    const notice = page.getByRole("region", { name: "Cookies" });
    await expect(notice).toContainText("We use one cookie, to keep you signed in.");
    expect(await audit(page)).toEqual([]);
    await notice.getByRole("button", { name: "Got it" }).click();
    await expect(notice).toHaveCount(0);
    await page.goto("/jobs");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(page.getByRole("region", { name: "Cookies" })).toHaveCount(0);
    const cookies = await page.context().cookies();
    expect(cookies.filter((c) => !c.name.startsWith("authjs"))).toEqual([]);
  });
});

for (const colorScheme of ["light", "dark"] as const) {
  test(`legal pages and the report form have no WCAG 2.2 AA violations (${colorScheme})`, async ({
    page,
  }) => {
    await page.emulateMedia({ colorScheme });
    for (const path of ["/privacy", "/terms"]) {
      await page.goto(path);
      expect(await audit(page), path).toEqual([]);
    }
    await openJob(page, "Data Analyst");
    await page.getByText("Report this job").click();
    expect(await audit(page), "report form").toEqual([]);
  });
}
