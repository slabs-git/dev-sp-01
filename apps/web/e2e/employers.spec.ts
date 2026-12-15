import { expect, test, type Page } from "@playwright/test";
import { signIn, audit } from "./helpers";

const unique = () => `${Date.now()}${Math.floor(Math.random() * 1e6)}`;

const DESCRIPTION = [
  "We’re hiring a product designer to shape how teams plan their week, from research to shipped UI.",
  "",
  "- Own discovery and design for planning features",
  "- Partner with two engineers and a product manager",
  "",
  "You’ll join a team of six that values clear writing and kind, direct reviews.",
].join("\n");

/** Sign in on a fresh company domain, create and claim it, and land on its dashboard. */
async function newCompany(page: Page): Promise<string> {
  const id = unique();
  await signIn(page, `owner@e2e-${id}.example`, "/employers/claim");
  await page.getByLabel("Company name").fill(`E2E Co ${id}`);
  await page.getByRole("button", { name: "Create and claim" }).click();
  await expect(page.getByRole("status")).toHaveText(`You now manage E2E Co ${id} on samepath.`);
  return `E2E Co ${id}`;
}

async function fillPost(page: Page, title: string) {
  await page.getByLabel("Job title").fill(title);
  await page.getByLabel("Location").fill("Boston, MA");
  await page.getByLabel("Description").fill(DESCRIPTION);
  await page.getByRole("radio", { name: /On your own site/ }).check();
  await page.getByLabel("Where people apply").fill("https://e2e.example/apply");
}

test("an existing company is claimed with a work email and shows its imported roles", async ({
  page,
}) => {
  await signIn(page, `jordan-${unique()}@fernwood.example`, "/employers");
  await page.getByRole("link", { name: "Claim your company" }).click();
  await page.getByRole("button", { name: "Claim Fernwood Labs" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Fernwood Labs");
  const rows = page.locator(".roles .role");
  await expect(rows.filter({ hasText: "Senior Backend Engineer" })).toContainText("Imported");
  // Closed roles live under their own filter.
  await page
    .getByRole("navigation", { name: "Filter roles" })
    .getByRole("link", { name: /Closed/ })
    .click();
  await expect(rows.filter({ hasText: "Closed Role Example" })).toContainText("Closed");
  // The landing page now sends them straight to the dashboard.
  await page.goto("/employers");
  await expect(page.getByRole("link", { name: "Go to your dashboard" })).toBeVisible();
});

test("views and apply clicks reach the dashboard; confirming adds the badge", async ({
  page,
  request,
}) => {
  await signIn(page, `stats-${unique()}@fernwood.example`, "/employers/claim");
  await page.getByRole("button", { name: "Claim Fernwood Labs" }).click();
  const row = page.locator(".roles .role").filter({ hasText: "Security Engineer" });
  const before = Number(await row.locator(".role-stats dd").first().innerText());
  await row.getByRole("link", { name: "Security Engineer", exact: true }).click();
  // The role's own control page, then its public listing.
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Security Engineer");
  await page.getByRole("link", { name: "View listing" }).click();
  await expect(page).toHaveURL(/\/jobs\/[0-9a-f-]{36}\/[a-z0-9-]+$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Security Engineer");
  const jobUrl = page.url();
  const id = new URL(jobUrl).pathname.split("/")[2]!;
  const apply = await request.get(`/jobs/${id}/apply`, { maxRedirects: 0 });
  expect(apply.status()).toBe(302);
  expect(apply.headers().location).toBe("https://fernwood.example/careers/demo-13");
  await page.goto("/employers/dashboard");
  expect(Number(await row.locator(".role-stats dd").first().innerText())).toBeGreaterThan(before);
  // Apply rate: at least one click now.
  await expect(row.locator(".role-stats dd").nth(1)).not.toHaveText("–");
  const confirm = row.getByRole("button", { name: "Confirm Security Engineer" });
  if (await confirm.count()) {
    await confirm.click();
    await expect(page.getByRole("status")).toHaveText(
      "Listing confirmed. It now shows as from a verified employer.",
    );
  }
  await expect(row).toContainText("Imported · confirmed");
});

test("personal email addresses can't claim a company", async ({ page }) => {
  await signIn(page, `someone-${unique()}@gmail.com`, "/employers/claim");
  await expect(
    page.getByText("To claim a company, sign out and sign in again with your work email."),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: /claim/i })).toHaveCount(0);
});

test("a direct post needs a salary, goes to review, and stays private until approved", async ({
  page,
  browser,
}) => {
  const company = await newCompany(page);
  await page.getByRole("link", { name: "Post a job" }).click();
  await fillPost(page, "Senior Product Designer");
  await page.getByRole("button", { name: "Submit for review" }).click();
  // Browser validation stops an empty salary first; bypass it to check the server's rule.
  await page.locator("form.block-form").evaluate((f) => f.setAttribute("novalidate", ""));
  await page.getByRole("button", { name: "Submit for review" }).click();
  await expect(page.getByText("Enter the salary range: both ends are required")).toBeVisible();
  await expect(page.getByLabel("Job title")).toHaveValue("Senior Product Designer");

  await page.getByLabel("Description").fill(DESCRIPTION);
  await page.getByLabel("Minimum").fill("140000");
  await page.getByLabel("Maximum").fill("175000");
  await page.getByRole("button", { name: "Submit for review" }).click();
  await expect(page.getByRole("status")).toHaveText(
    "Job submitted. We review direct posts within one business day.",
  );
  const row = page.locator(".roles .role").filter({ hasText: "Senior Product Designer" });
  await expect(row).toContainText("Direct post");
  await expect(row).toContainText("In review");

  // Members see it with a notice; everyone else gets a 404, and search doesn't list it.
  const controlHref = await row
    .getByRole("link", { name: "Senior Product Designer", exact: true })
    .getAttribute("href");
  const postId = new URL(controlHref!, page.url()).pathname.split("/")[3]!;
  await page.goto(`/jobs/${postId}`);
  await expect(
    page.getByText(`Only people at ${company} can see this post until it’s approved.`),
  ).toBeVisible();
  await expect(page.getByRole("complementary", { name: "Job summary" })).toContainText(
    "$140K – $175K",
  );
  const stranger = await browser.newPage();
  expect((await stranger.goto(page.url()))?.status()).toBe(404);
  const pendingId = new URL(page.url()).pathname.split("/")[2]!;
  expect(
    (await stranger.request.get(`/jobs/${pendingId}/apply`, { maxRedirects: 0 })).status(),
  ).toBe(404);
  await stranger.goto(`/jobs?q=${encodeURIComponent("Senior Product Designer")}`);
  await expect(stranger.getByText(company)).toHaveCount(0);
  await stranger.close();

  await page.goto("/employers/dashboard");
  await row.getByRole("button", { name: "Remove Senior Product Designer from samepath" }).click();
  await expect(page.getByRole("status")).toHaveText(
    "Listing removed from samepath. It won’t come back with the next import.",
  );
  // Removed roles move to the Closed filter.
  await expect(row).toHaveCount(0);
  await page
    .getByRole("navigation", { name: "Filter roles" })
    .getByRole("link", { name: /Closed/ })
    .click();
  await expect(row).toContainText("Removed");
});

for (const colorScheme of ["light", "dark"] as const) {
  test(`employer pages have no WCAG 2.2 AA violations (${colorScheme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme });
    await page.goto("/employers");
    expect(await audit(page), "/employers").toEqual([]);
    await newCompany(page);
    expect(await audit(page), "dashboard").toEqual([]);
    await page.getByRole("link", { name: "Post a job" }).click();
    expect(await audit(page), "post").toEqual([]);
    await page.goto("/employers/claim");
    expect(await audit(page), "claim").toEqual([]);
  });
}
