import { audit } from "./helpers";
import { expect, test } from "@playwright/test";

// Runs against the demo dataset (`pnpm --filter @samepath/worker demo`): 14 open jobs at 4 companies.

test.describe("search", () => {
  test("lists open jobs newest first and hides closed ones", async ({ page }) => {
    await page.goto("/jobs");
    await expect(page.getByRole("status")).toContainText("14 open jobs");
    const titles = page.locator(".job-card-title");
    await expect(titles.first()).toHaveText("Senior Backend Engineer");
    await expect(page.getByText("Closed Role Example")).toHaveCount(0);
  });

  test("keyword search ranks title matches and keeps the query in the URL", async ({ page }) => {
    await page.goto("/");
    await page.getByLabel("Role or skill").fill("data engineer");
    await page.getByRole("button", { name: "Search jobs" }).click();
    await expect(page).toHaveURL(/\/jobs\?q=data\+engineer/);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("data engineer jobs");
    await expect(page.locator(".job-card-title").first()).toHaveText("Senior Data Engineer");
  });

  test("filters combine and survive a reload", async ({ page }) => {
    await page.goto("/jobs");
    const filters = page.getByRole("search", { name: "Search and filter jobs" });
    // Phones fold the extra filters away so results come first; open them there.
    const more = filters.getByText("More filters");
    if (await more.isVisible()) await more.click();
    await filters.getByLabel("Remote", { exact: true }).check();
    await filters.getByLabel("Minimum salary (USD a year)").selectOption("150000");
    await filters.getByRole("button", { name: "Update results" }).click();
    await expect(page).toHaveURL(/remote=remote/);
    await expect(page.getByRole("status")).toContainText("3 open jobs");
    await page.reload();
    await expect(filters.getByLabel("Remote", { exact: true })).toBeChecked();
    await expect(page.locator(".job-card-title")).toHaveText([
      "Frontend Engineer",
      "Staff Platform Engineer",
      "Senior Product Manager",
    ]);
  });

  test("reads a plain-language search into filters, with a way back to exact words", async ({
    page,
  }) => {
    await page.goto("/");
    await page.getByLabel("Role or skill").fill("remote jobs paying over $150k");
    await page.getByRole("button", { name: "Search jobs" }).click();
    await expect(page.getByRole("status")).toContainText("3 open jobs");
    await expect(page.getByText("Searching for")).toBeVisible();
    await expect(page.locator(".search-understood .sw-badge")).toHaveText([
      "$150K+ a year",
      "Remote",
    ]);
    const filters = page.getByRole("search", { name: "Search and filter jobs" });
    await expect(filters.getByLabel("Remote", { exact: true })).toBeChecked();
    await expect(filters.getByLabel("Role or skill")).toHaveValue("");
    await page.getByRole("link", { name: "search these exact words" }).click();
    await expect(page).toHaveURL(/exact=1/);
    await expect(page.getByText("Searching for")).toHaveCount(0);
  });

  test("hourly pay counts toward the annual salary floor", async ({ page }) => {
    await page.goto("/jobs?salary=100000&remote=onsite");
    await expect(page.locator(".job-card-title")).toHaveText(["Data Analyst", "Security Engineer"]);
  });

  test("no results shows a way out", async ({ page }) => {
    await page.goto("/jobs?q=underwater+basket+weaving");
    await expect(page.getByRole("heading", { name: "No jobs match yet" })).toBeVisible();
    await page.getByRole("link", { name: "Clear all filters" }).click();
    await expect(page).toHaveURL(/\/jobs$/);
  });

  test("filtered pages are not indexed; plain keyword pages are", async ({ page }) => {
    await page.goto("/jobs?q=engineer&remote=remote");
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
    await page.goto("/jobs?q=engineer");
    await expect(page.locator('meta[name="robots"]')).toHaveCount(0);
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
      "href",
      /\/jobs\?q=engineer$/,
    );
  });
});

test.describe("job page", () => {
  test("shows salary, source and an apply link, with sanitized description and JobPosting data", async ({
    page,
  }) => {
    await page.goto("/jobs?q=senior+backend");
    await page.getByRole("link", { name: "Senior Backend Engineer" }).click();
    await expect(page).toHaveURL(/\/jobs\/[0-9a-f-]{36}\/senior-backend-engineer-fernwood-labs$/);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Senior Backend Engineer");
    const summary = page.getByRole("complementary", { name: "Job summary" });
    await expect(summary).toContainText("$180K – $220K");
    await expect(summary).toContainText("From Fernwood Labs’s Greenhouse board");
    await expect(page.getByText("Verified employer")).toBeVisible();
    const apply = summary.getByRole("link", { name: /Apply on Fernwood Labs’s site/ });
    // The apply link counts the click, then redirects to the employer's own application.
    const applyHref = await apply.getAttribute("href");
    expect(applyHref).toMatch(/^\/jobs\/[0-9a-f-]{36}\/apply$/);
    const redirect = await page.request.get(applyHref!, { maxRedirects: 0 });
    expect(redirect.headers().location).toBe("https://fernwood.example/careers/demo-1");
    await expect(apply).toHaveAttribute("target", "_blank");
    // The feed's <script> and onclick never reach the page.
    expect(
      await page.evaluate(() => (window as unknown as { __pwned?: boolean }).__pwned),
    ).toBeUndefined();
    await expect(page.locator(".job-description [onclick]")).toHaveCount(0);
    const ld = JSON.parse(
      (await page.locator('script[type="application/ld+json"]').textContent()) ?? "{}",
    ) as Record<string, unknown>;
    expect(ld).toMatchObject({
      "@type": "JobPosting",
      title: "Senior Backend Engineer",
      employmentType: "FULL_TIME",
    });
    expect(ld.baseSalary).toMatchObject({
      currency: "USD",
      value: { minValue: 180000, maxValue: 220000, unitText: "YEAR" },
    });
  });

  test("a wrong slug redirects to the canonical URL; an unknown id is a 404", async ({ page }) => {
    await page.goto("/jobs?q=senior+backend");
    const href = await page
      .getByRole("link", { name: "Senior Backend Engineer" })
      .getAttribute("href");
    const id = href!.split("/")[2]!;
    await page.goto(`/jobs/${id}/some-old-title`);
    await expect(page).toHaveURL(href!);
    await page.goto(`/jobs/${id}`);
    await expect(page).toHaveURL(href!);
    const res = await page.goto("/jobs/00000000-0000-4000-8000-000000000000/x");
    expect(res?.status()).toBe(404);
  });
});

test.describe("companies", () => {
  test("index and company page list open roles", async ({ page }) => {
    await page.goto("/companies");
    await page.getByRole("link", { name: /Fernwood Labs/ }).click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Fernwood Labs");
    await expect(page.locator(".company-meta")).toContainText("4 open roles");
    await expect(page.locator(".job-card-title")).toHaveCount(4);
  });
});

for (const colorScheme of ["light", "dark"] as const) {
  test.describe(`${colorScheme} theme accessibility`, () => {
    test.use({ colorScheme });
    for (const path of ["/jobs", "/jobs?q=zzzz", "/companies", "/companies/fernwood.example"]) {
      test(`${path} has no WCAG 2.2 AA violations`, async ({ page }) => {
        await page.goto(path);
        expect(await audit(page)).toEqual([]);
      });
    }
    test("a job page has no WCAG 2.2 AA violations", async ({ page }) => {
      await page.goto("/jobs?q=senior+backend");
      await page.getByRole("link", { name: "Senior Backend Engineer" }).click();
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      // Next streams metadata for dynamic pages; wait for the <title> before auditing.
      await expect(page).toHaveTitle(/Senior Backend Engineer/);
      expect(await audit(page)).toEqual([]);
    });
  });
}
