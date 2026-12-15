import { expect, test } from "@playwright/test";
import { freshEmail, openJobFromResults, signIn } from "./helpers";

test("track an application from Apply click through to the tracker", async ({ page }, info) => {
  await signIn(page, freshEmail(info), "/jobs?q=senior+backend");
  await openJobFromResults(page, "Senior Backend Engineer");
  await expect(page).toHaveURL(/\/jobs\/[0-9a-f-]{36}\//);
  const jobUrl = page.url();
  const jobId = /\/jobs\/([0-9a-f-]{36})\//.exec(jobUrl)![1];

  // Before any Apply click: a quiet "I applied".
  await expect(
    page.getByRole("button", { name: "I applied: track Senior Backend Engineer" }),
  ).toBeVisible();

  // Apply opens the employer's site in a new tab; coming back, the page asks whether you applied.
  const res = await page.request.get(`/jobs/${jobId}/apply`, { maxRedirects: 0 });
  expect(res.status()).toBe(302);
  await page.reload();
  await expect(page.getByText("Did you apply?")).toBeVisible();
  await page.getByRole("button", { name: "Yes, I applied: track Senior Backend Engineer" }).click();
  await expect(page).toHaveURL(jobUrl);
  await expect(page.getByText(/You applied/)).toBeVisible();

  const stage = page.getByLabel("Application stage for Senior Backend Engineer");
  await expect(stage).toHaveValue("applied");
  await stage.selectOption("interviewing");
  // Wait for the save itself: the select shows the new value before the server has it, and
  // leaving the page straight away can cancel the request.
  await Promise.all([
    page.waitForResponse((r) => r.request().method() === "POST" && r.url().includes("/jobs/")),
    page.getByRole("button", { name: "Update" }).click(),
  ]);
  await expect(page.getByLabel("Application stage for Senior Backend Engineer")).toHaveValue(
    "interviewing",
  );

  await page.goto("/saved?tab=applications");
  await expect(page.getByRole("link", { name: /Applications \(1\)/ })).toBeVisible();
  const row = page.locator(".tracked-job");
  await expect(row.locator(".job-card-title")).toHaveText("Senior Backend Engineer");
  await expect(row.locator(".sw-badge").last()).toHaveText("Interviewing");

  const data = (await (await page.request.get("/account/export")).json()) as {
    applications: { stage: string }[];
  };
  expect(data.applications).toMatchObject([{ stage: "interviewing" }]);

  // Stop tracking: the recent Apply click brings it back as a "Did you apply?" prompt.
  await page.getByRole("button", { name: "Stop tracking Senior Backend Engineer" }).click();
  await expect(page.getByRole("heading", { name: "Did you apply?" })).toBeVisible();
  await expect(page.locator(".tracked-job")).toHaveCount(0);
});

test("marking applied while signed out asks you to sign in first", async ({ page }) => {
  await page.goto("/jobs?q=senior+backend");
  await openJobFromResults(page, "Senior Backend Engineer");
  await page.getByRole("button", { name: "I applied: track Senior Backend Engineer" }).click();
  await expect(page).toHaveURL(/\/signin\?next=/);
});
