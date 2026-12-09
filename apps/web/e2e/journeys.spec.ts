import { expect, test } from "@playwright/test";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { E2E_SECRET, OUTBOX } from "../playwright.config";
import { freshEmail, signIn, signInAsAdmin, withDb } from "./helpers";

/**
 * End-to-end journeys across roles. They run in the late "admin" project because the employer
 * journey approves a post, which would shift the counts other specs assert.
 */

test("job seeker: search, save, alert email, apply, unsubscribe", async ({
  page,
  baseURL,
}, info) => {
  const email = freshEmail(info);
  await signIn(page, email, "/");

  // Search from the home page and save a job.
  await page.getByLabel("Role or skill").fill("data engineer");
  await page.getByRole("button", { name: "Search jobs" }).click();
  await page.getByRole("button", { name: "Save Senior Data Engineer" }).click();
  await expect(page.getByRole("button", { name: /Saved: Senior Data Engineer/ })).toBeVisible();

  // Save the search with daily alerts.
  await page.getByLabel("Email me new jobs for this search").selectOption("daily");
  await page.getByRole("button", { name: "Save search" }).click();
  await expect(page.getByRole("status")).toHaveText(
    "Search saved. We’ll email you when new jobs match.",
  );

  // A day later the alert runs (here: move the window back, then run the same code the worker runs).
  await withDb(async (db) => {
    const { savedSearches, users } = await import("@samepath/db");
    const { eq, sql } = await import("drizzle-orm");
    const [user] = await db.select({ id: users.id }).from(users).where(eq(users.email, email));
    await db
      .update(savedSearches)
      .set({ lastAlertedAt: sql`now() - interval '30 days'` })
      .where(eq(savedSearches.userId, user!.id));
    const { runAlerts } = await import("@samepath/members");
    const { createMailer } = await import("@samepath/email");
    const result = await runAlerts(db, "daily", {
      mailer: createMailer({ apiKey: "", outboxDir: OUTBOX }),
      siteUrl: baseURL!,
      secret: E2E_SECRET,
    });
    expect(result.sent).toBeGreaterThanOrEqual(1);
  });
  let alert: { subject: string; text: string } | undefined;
  for (const f of (await readdir(OUTBOX)).sort().reverse()) {
    const mail = JSON.parse(await readFile(join(OUTBOX, f), "utf8")) as {
      to: string;
      subject: string;
      text: string;
    };
    if (mail.to === email && mail.subject.includes("data engineer")) {
      alert = mail;
      break;
    }
  }
  expect(alert?.subject).toMatch(/^\d+ new jobs?: data engineer$/);

  // Open the job from the email and apply.
  const jobLink = alert!.text.match(
    new RegExp(`${baseURL}/jobs/[0-9a-f-]{36}/senior-data-engineer-ochre-analytics`),
  )![0];
  await page.goto(jobLink);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Senior Data Engineer");
  const applyHref = await page
    .getByRole("link", { name: /Apply on Ochre Analytics’s site/ })
    .getAttribute("href");
  expect((await page.request.get(applyHref!, { maxRedirects: 0 })).headers().location).toMatch(
    /^https:\/\/ochre\.example\//,
  );

  // Unsubscribe from the email link.
  await page.goto(alert!.text.match(/Unsubscribe: (\S+)/)![1]!);
  await page.getByRole("button", { name: "Turn off alerts" }).click();
  await expect(page.getByRole("heading", { name: "Alerts turned off" })).toBeVisible();
  await page.goto("/saved");
  await expect(page.locator(".job-card-title")).toHaveText(["Senior Data Engineer"]);
});

test("employer: claim, post, approval, a seeker applies, stats update", async ({
  page,
  browser,
}) => {
  const id = `${Date.now()}${Math.floor(Math.random() * 1e6)}`;
  const title = `Journey Engineer ${id}`;

  // The employer claims a new company and posts a job.
  await signIn(page, `founder@e2e-${id}.example`, "/employers");
  await page.getByRole("link", { name: "Claim your company" }).click();
  await page.getByLabel("Company name").fill(`Journey Co ${id}`);
  await page.getByRole("button", { name: "Create and claim" }).click();
  await page.getByRole("link", { name: "Post a job" }).click();
  await page.getByLabel("Job title").fill(title);
  await page.getByLabel("Location").fill("Remote (US)");
  await page.getByLabel("Work arrangement").selectOption("remote");
  await page.getByLabel("Minimum").fill("150000");
  await page.getByLabel("Maximum").fill("185000");
  await page
    .getByLabel("Description")
    .fill(
      Array.from(
        { length: 4 },
        () =>
          "Build the systems that keep our customers’ data fresh and trustworthy, with a small senior team.",
      ).join("\n\n"),
    );
  await page.getByLabel("Where people apply").fill(`https://e2e-${id}.example/careers/journey`);
  await page.getByRole("button", { name: "Submit for review" }).click();
  await expect(page.locator(".roles .role").filter({ hasText: title })).toContainText("In review");

  // An admin approves it.
  const admin = await browser.newPage();
  await signInAsAdmin(admin, "/admin?tab=review");
  await admin.getByRole("button", { name: new RegExp(`Approve ${title}`) }).click();
  await expect(admin.getByRole("status")).toHaveText("Approved. The job is live and dated today.");
  await admin.close();

  // A job seeker finds it with filters, opens it and clicks apply.
  const seeker = await browser.newPage();
  await seeker.goto(`/jobs?q=${encodeURIComponent(title)}&remote=remote&salary=150000`);
  await seeker.getByRole("link", { name: title, exact: true }).click();
  await expect(seeker.getByRole("complementary", { name: "Job summary" })).toContainText(
    "$150K – $185K",
  );
  await expect(seeker.getByRole("complementary", { name: "Job summary" })).toContainText(
    "Posted directly by the employer",
  );
  const applyHref = await seeker
    .getByRole("link", { name: /Apply on Journey Co/ })
    .getAttribute("href");
  expect((await seeker.request.get(applyHref!, { maxRedirects: 0 })).headers().location).toBe(
    `https://e2e-${id}.example/careers/journey`,
  );
  await seeker.close();

  // The employer sees the view and the click.
  await page.goto("/employers/dashboard");
  const row = page.locator(".roles .role").filter({ hasText: title });
  await expect(row).toContainText("Live");
  await expect(row.locator(".role-stats dd").nth(0)).toHaveText("1");
  await expect(row.locator(".role-stats dd").nth(1)).toHaveText("100%");
});
