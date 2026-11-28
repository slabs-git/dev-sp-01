import { expect, test, type Browser, type Page } from "@playwright/test";
import { audit, freshEmail, signIn, signInAsAdmin, withDb } from "./helpers";

const unique = () => `${Date.now()}${Math.floor(Math.random() * 1e6)}`;
const DESCRIPTION = Array.from(
  { length: 4 },
  () => "You’ll design and ship planning tools with a small team that values clear writing.",
).join("\n\n");

/** An employer on a fresh domain submits a post; returns their page and the post's title. */
async function submitPost(
  browser: Browser,
  title: string,
): Promise<{ employer: Page; company: string }> {
  const employer = await browser.newPage();
  const id = unique();
  await signIn(employer, `owner@e2e-${id}.example`, "/employers/claim");
  await employer.getByLabel("Company name").fill(`Admin Test ${id}`);
  await employer.getByRole("button", { name: "Create and claim" }).click();
  await employer.getByRole("link", { name: "Post a job" }).click();
  await employer.getByLabel("Job title").fill(title);
  await employer.getByLabel("Location").fill("Remote (US)");
  await employer.getByLabel("Minimum").fill("120000");
  await employer.getByLabel("Maximum").fill("150000");
  await employer.getByLabel("Description").fill(DESCRIPTION);
  await employer.getByLabel("Where people apply").fill("https://e2e.example/apply");
  await employer.getByRole("button", { name: "Submit for review" }).click();
  await expect(employer.getByRole("status")).toContainText("Job submitted");
  return { employer, company: `Admin Test ${id}` };
}

test("the console is a 404 for everyone but admins", async ({ page }, info) => {
  expect((await page.goto("/admin"))?.status()).toBe(404);
  await signIn(page, freshEmail(info));
  expect((await page.goto("/admin"))?.status()).toBe(404);
  await expect(page.getByRole("link", { name: "Admin console" })).toHaveCount(0);
});

test("approving a direct post lists it in search, dated today", async ({ page, browser }) => {
  const title = `Planning Designer ${unique()}`;
  const { employer, company } = await submitPost(browser, title);
  await signInAsAdmin(page, "/admin?tab=review");
  await expect(page.getByRole("link", { name: "Review queue" })).toContainText("(");
  await page.getByRole("button", { name: `Approve ${title} at ${company}` }).click();
  await expect(page.getByRole("status")).toHaveText("Approved. The job is live and dated today.");

  await page.goto(`/jobs?q=${encodeURIComponent(title)}`);
  const card = page.locator(".job-card").filter({ hasText: title });
  await expect(card).toContainText(company);
  await expect(card).toContainText("Posted today");
  await employer.goto("/employers/dashboard");
  await expect(employer.locator(".data-table tbody tr").filter({ hasText: title })).toContainText(
    "Live",
  );
  await employer.close();
});

test("rejecting needs a note, and the employer sees it", async ({ page, browser }) => {
  const title = `Rejected Role ${unique()}`;
  const { employer, company } = await submitPost(browser, title);
  await signInAsAdmin(page, "/admin?tab=review");
  const item = page.locator(".admin-item").filter({ hasText: title });
  await item
    .getByLabel(`Note to the employer about ${title}`)
    .fill("The salary doesn’t match your careers page");
  await item.getByRole("button", { name: `Reject ${title} at ${company}` }).click();
  await expect(page.getByRole("status")).toHaveText(
    "Rejected. The employer sees your note on their dashboard.",
  );
  await employer.goto("/employers/dashboard");
  const row = employer.locator(".data-table tbody tr").filter({ hasText: title });
  await expect(row).toContainText("Not approved");
  await expect(row).toContainText("Reviewer: The salary doesn’t match your careers page");
  await employer.close();
});

test("a reported listing can be removed, and restored", async ({ page, browser }) => {
  const title = `Reported Role ${unique()}`;
  const { employer } = await submitPost(browser, title);
  await employer.close();
  const jobId = await withDb(async (db) => {
    const { approvePost, fileReport } = await import("@samepath/admin");
    const { jobs } = await import("@samepath/db");
    const { eq } = await import("drizzle-orm");
    const [job] = await db.select({ id: jobs.id }).from(jobs).where(eq(jobs.title, title));
    await approvePost(db, job!.id);
    await fileReport(db, job!.id, { reason: "scam", details: "Asks for a deposit to apply" });
    return job!.id;
  });
  await signInAsAdmin(page, "/admin?tab=reports");
  const item = page.locator(".admin-item").filter({ hasText: title });
  await expect(item).toContainText("Scam or fake");
  await expect(item).toContainText("Asks for a deposit to apply");
  await item.getByRole("button", { name: `Remove ${title} and resolve` }).click();
  await expect(page.getByRole("status")).toHaveText("Listing removed.");
  expect((await page.request.get(`/jobs/${jobId}`, { maxRedirects: 0 })).status()).toBe(404);

  await page.goto("/admin?tab=removed");
  await page.getByRole("button", { name: `Restore ${title}` }).click();
  await expect(page.getByRole("status")).toHaveText("Listing restored.");
  expect((await page.request.get(`/jobs/${jobId}`, { maxRedirects: 0 })).status()).toBe(308);
});

test("sources can be paused and resumed", async ({ page }) => {
  const source = "lever:ochre";
  await withDb(async (db) => {
    const { sources } = await import("@samepath/db");
    const { eq } = await import("drizzle-orm");
    await db.update(sources).set({ status: "active" }).where(eq(sources.name, source));
  });
  await signInAsAdmin(page, "/admin?tab=sources");
  const row = page.locator(".data-table tbody tr").filter({ hasText: source });
  await row.getByRole("button", { name: `Pause ${source}` }).click();
  await expect(row).toContainText("disabled");
  await row.getByRole("button", { name: `Resume ${source}` }).click();
  await expect(row).toContainText("active");
});

for (const colorScheme of ["light", "dark"] as const) {
  test(`every admin tab has no WCAG 2.2 AA violations (${colorScheme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme });
    await signInAsAdmin(page);
    for (const tab of ["overview", "review", "reports", "sources", "duplicates", "removed"]) {
      await page.goto(`/admin?tab=${tab}`);
      expect(await audit(page), tab).toEqual([]);
    }
  });
}
