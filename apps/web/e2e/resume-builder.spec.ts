import { expect, test } from "@playwright/test";
import { audit, freshEmail, openJobFromResults, signIn } from "./helpers";

const RESUME = `Sam Tester
sam.tester@example.com | (555) 010-3000 | github.com/samtester

SUMMARY
Backend engineer who keeps services fast and boring.

EXPERIENCE
Backend Engineer, Acme Cloud    Mar 2021 - Present
- Mentored two new engineers
- Moved billing to PostgreSQL with no downtime
- Rewrote the rate limiter in Go, cutting p99 latency 40%

Support Engineer, Northwind    Jun 2018 - Feb 2021
- Answered 3,000 tickets a year

PROJECTS
Queue watcher
- A Kafka lag dashboard for small teams

AWARDS
Engineer of the year

LANGUAGES
English (native), Portuguese (fluent)
`;

test("resume: import details, build, choose, tailor to a job, keep what was sent", async ({
  page,
}, info) => {
  await signIn(page, freshEmail(info), "/profile");
  const card = page.locator("#import");
  await card
    .getByLabel("Resume")
    .setInputFiles({ name: "resume.txt", mimeType: "text/plain", buffer: Buffer.from(RESUME) });
  await card.getByRole("button", { name: "Read my resume" }).click();

  // The parts that aren't Milestones are offered for the resume, and skipped sections are named.
  await expect(card.getByLabel("Use these on your resume")).toBeChecked();
  await expect(card.getByLabel("Summary")).toHaveValue(
    "Backend engineer who keeps services fast and boring.",
  );
  await expect(card.getByLabel("Email")).toHaveValue("sam.tester@example.com");
  await expect(card.getByLabel("Languages")).toHaveValue("English (native), Portuguese (fluent)");
  await expect(card.getByText("We didn’t read AWARDS.")).toBeVisible();
  expect(await audit(page)).toEqual([]);
  await card.getByRole("button", { name: "Add milestones" }).click();
  await expect(page.locator("#blocks .block-list > li")).toHaveCount(3);

  // The resume is built from the Milestones, with the imported details.
  await page.getByRole("link", { name: "Your resume" }).click();
  await expect(page).toHaveURL(/\/profile\/resume$/);
  const paper = page.locator(".resume-paper");
  await expect(paper).toContainText("Backend engineer who keeps services fast and boring.");
  await expect(paper.locator(".resume-name")).toHaveText("Sam Tester");
  await expect(paper).toContainText("sam.tester@example.com");
  await expect(paper).toContainText("github.com/samtester");
  await expect(paper.locator("h3")).toHaveText([
    "Summary",
    "Experience",
    "Projects",
    "Skills",
    "Languages",
  ]);
  expect(await audit(page)).toEqual([]);

  // Leave the support job off.
  await page.getByLabel(/^Support Engineer/).uncheck();
  await page.getByRole("button", { name: "Save resume" }).click();
  await expect(page.getByRole("status")).toHaveText("Resume saved.");
  await expect(paper).not.toContainText("Northwind");

  const pdf = await page.request.get("/profile/resume/download?format=pdf");
  expect(pdf.headers()["content-type"]).toBe("application/pdf");
  expect(pdf.headers()["content-disposition"]).toContain("resume.pdf");
  expect((await pdf.body()).subarray(0, 5).toString()).toBe("%PDF-");
  const txt = await (await page.request.get("/profile/resume/download?format=txt")).text();
  expect(txt).toContain("EXPERIENCE");
  expect(txt).not.toContain("Northwind");

  // Tailor it to a job that names Go, PostgreSQL and Kafka.
  await page.goto("/jobs?q=senior+backend");
  await openJobFromResults(page, "Senior Backend Engineer");
  const jobUrl = page.url();
  await page.getByRole("link", { name: "Tailor my resume" }).click();
  await expect(page.getByRole("heading", { name: "Tailor your resume" })).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Your resume shows 3 of 3 skills this job names" }),
  ).toBeVisible();
  // Matching bullets move up; the words stay the same.
  const firstJob = paper.locator(".resume-item").first();
  await expect(firstJob.locator("li").last()).toHaveText("Mentored two new engineers");
  await expect(firstJob).toHaveClass(/is-match/);
  expect(await audit(page)).toEqual([]);

  // Leaving the project off shows where Kafka went.
  await page.getByLabel(/^Queue watcher/).uncheck();
  await page.getByRole("button", { name: "Update preview" }).click();
  await expect(page.getByText(/On a milestone you left off:.*Kafka/)).toBeVisible();
  await expect(paper).not.toContainText("Queue watcher");

  // Downloading keeps a copy with the job.
  const dl = page.getByRole("link", { name: "Download PDF" });
  const res = await page.request.get((await dl.getAttribute("href"))!);
  expect(res.headers()["content-disposition"]).toContain("resume-");
  await page.goto(jobUrl);
  await page.getByRole("link", { name: "See what you sent" }).click();
  await expect(page.getByRole("heading", { name: "The resume you downloaded" })).toBeVisible();
  await expect(paper).not.toContainText("Queue watcher");

  // The application shows it too.
  await page.goto(jobUrl);
  await page.getByRole("button", { name: "I applied: track Senior Backend Engineer" }).click();
  // Wait for the save to finish: navigating away straight after the click can cancel it.
  await expect(page.getByText(/You applied/)).toBeVisible();
  await page.goto("/saved?tab=applications");
  await page.getByRole("link", { name: "Resume you sent for Senior Backend Engineer" }).click();
  await expect(page.getByRole("heading", { name: "The resume you downloaded" })).toBeVisible();
});

test("resume pages and downloads need you signed in", async ({ page }) => {
  await page.goto("/profile/resume");
  await expect(page).toHaveURL(/\/signin\?next=%2Fprofile%2Fresume/);
  expect((await page.request.get("/profile/resume/download")).status()).toBe(401);
});
