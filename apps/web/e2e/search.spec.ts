import { sql } from "drizzle-orm";
import { audit, openJobFromResults, withDb } from "./helpers";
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

  test("filter pills show counts, apply on pick, combine and survive a reload", async ({
    page,
  }) => {
    await page.goto("/jobs");
    const filters = page.getByRole("search", { name: "Search and filter jobs" });
    const pill = (name: string) => filters.locator("details.pill", { hasText: name });
    await pill("Work arrangement").locator("summary").click();
    const remote = filters.getByRole("checkbox", { name: /^Remote/ });
    // Each option says how many jobs it would show.
    await expect(remote).toHaveAccessibleName(/^Remote\W+6 jobs$/);
    await remote.check();
    await expect(page).toHaveURL(/remote=remote/);
    // The pill now names what's picked.
    await expect(pill("Work arrangement").locator("summary")).toContainText("Remote");
    await pill("Pay").locator("summary").click();
    await filters.getByRole("radio", { name: /^\$150K\+ a year/ }).check();
    await expect(page).toHaveURL(/salary=150000/);
    await expect(page.getByRole("status")).toContainText("3 open jobs");
    await page.reload();
    const hidden = { includeHidden: true } as const;
    await expect(filters.getByRole("checkbox", { name: /^Remote/, ...hidden })).toBeChecked();
    await expect(filters.getByRole("radio", { name: /^\$150K\+ a year/, ...hidden })).toBeChecked();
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
    await expect(
      filters.getByRole("checkbox", { name: /^Remote/, includeHidden: true }),
    ).toBeChecked();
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

  test("no results says which filter to drop, with counts", async ({ page }) => {
    await page.goto("/jobs?q=data+analyst&company=nobody.example");
    await expect(page.getByRole("heading", { name: "No jobs match yet" })).toBeVisible();
    const rescue = page.getByRole("list", { name: "Searches with results" });
    // Dropping the keyword still leaves no jobs at that company, so only the company is offered.
    await expect(rescue.getByRole("link")).toHaveCount(1);
    await expect(rescue.getByRole("link")).toHaveText(/^Without nobody\.example: \d+ jobs?$/);
    expect(await audit(page)).toEqual([]);
    await rescue.getByRole("link").click();
    await expect(page).toHaveURL(/\/jobs\?q=data\+analyst$/);
    await expect(page.locator(".job-card-title").first()).toBeVisible();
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
    await openJobFromResults(page, "Senior Backend Engineer");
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
      .getByRole("link", { name: "Senior Backend Engineer", exact: true })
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

test.describe("split view", () => {
  test("wide screens open a result beside the list; j and k move through results", async ({
    page,
    isMobile,
  }) => {
    test.skip(isMobile, "The split view is for wide screens; phones open the job page.");
    await page.goto("/jobs");
    const pane = page.getByRole("complementary", { name: "Selected job" });
    // The first result is open to start with, and marked in the list.
    await expect(pane.getByRole("heading", { level: 2 })).toHaveText("Senior Backend Engineer");
    await expect(page.locator(".job-card[data-selected]")).toContainText("Senior Backend Engineer");
    await page.locator(".job-card-title a", { hasText: "Data Analyst" }).click();
    await expect(pane.getByRole("heading", { level: 2 })).toHaveText("Data Analyst");
    await expect(pane).toContainText("$40 – $55");
    await expect(page).toHaveURL(/[?&]job=[0-9a-f-]{36}/);
    await expect(page.locator(".job-card", { hasText: "Data Analyst" })).toContainText("Viewed");
    // The selection survives a reload.
    await page.reload();
    await expect(pane.getByRole("heading", { level: 2 })).toHaveText("Data Analyst");
    await page.locator("body").click({ position: { x: 5, y: 300 } });
    await page.keyboard.press("j");
    await expect(pane.getByRole("heading", { level: 2 })).toHaveText("Senior Data Engineer");
    await page.keyboard.press("k");
    await expect(pane.getByRole("heading", { level: 2 })).toHaveText("Data Analyst");
    // The full page is a link away, and Apply goes straight to the employer.
    await expect(
      pane.getByRole("link", { name: /^Apply on Ochre Analytics’s site/ }),
    ).toHaveAttribute("href", /\/jobs\/[0-9a-f-]{36}\/apply$/);
    await pane.getByRole("link", { name: /^Open full page/ }).click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Data Analyst");
  });

  test("phones open the job page from a result", async ({ page, isMobile }) => {
    test.skip(!isMobile, "Phones only");
    await page.goto("/jobs");
    await expect(page.getByRole("complementary", { name: "Selected job" })).toBeHidden();
    await page.locator(".job-card-title a", { hasText: "Data Analyst" }).click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Data Analyst");
  });

  test("results show the skills the matches ask for, each one a search", async ({ page }) => {
    await page.goto("/jobs");
    const strip = page.locator(".results-meta .skill-strip");
    await expect(strip).toContainText("Skills these jobs ask for");
    const first = strip.getByRole("link").first();
    await first.click();
    await expect(page).toHaveURL(/skills=/);
    await page.goto("/jobs");
    await expect(page.getByRole("navigation", { name: "Sort results" })).toBeVisible();
  });
});

test.describe("job page context", () => {
  test("shows how the pay compares, the company and similar jobs elsewhere", async ({ page }) => {
    await page.goto("/jobs?q=senior+backend");
    await openJobFromResults(page, "Senior Backend Engineer");
    await expect(page.getByRole("region", { name: "How this pay compares" })).toContainText(
      "median",
    );
    await expect(page.locator(".company-card")).toContainText("open roles");
    const similar = page.getByRole("region", { name: "Similar jobs at other companies" });
    await expect(similar.locator(".job-card").first()).toBeVisible();
    await expect(similar).not.toContainText("Fernwood Labs");
  });

  test("a role that closed and came back says so", async ({ page }) => {
    await page.goto("/jobs?q=senior+backend");
    await openJobFromResults(page, "Senior Backend Engineer");
    const id = /\/jobs\/([0-9a-f-]{36})\//.exec(page.url())![1]!;
    const details = page.locator(".job-facts");
    // The same role at the same company, closed ten days ago. (No "before" check: the other
    // project's copy of this test adds its own closed twin at the same time.)
    const twin = `e2e-twin-${test.info().project.name}`;
    await withDb((db) =>
      db.execute(sql`
        insert into jobs (company_id, source_id, external_id, title, normalized_title,
          description_html, description_text, apply_url, fingerprint, first_seen_at, closed_at)
        select company_id, source_id, ${twin}, title, normalized_title, '', '', apply_url,
          ${twin}, now() - interval '60 days', now() - interval '10 days'
        from jobs where id = ${id}
      `),
    );
    try {
      await page.reload();
      await expect(details.getByText("Open again")).toBeVisible();
      await expect(details).toContainText(
        /closed this role on [A-Z][a-z]{2} \d{1,2}, then reposted it/,
      );
      expect(await audit(page)).toEqual([]);
    } finally {
      await withDb((db) => db.execute(sql`delete from jobs where external_id = ${twin}`));
    }
  });
});

test.describe("companies", () => {
  test("the directory can be searched and sorted", async ({ page }) => {
    await page.goto("/companies");
    await expect(page.locator(".directory-card")).toHaveCount(4);
    await page.getByLabel("Company name").fill("ochre");
    await page.getByRole("button", { name: "Find" }).click();
    await expect(page).toHaveURL(/\/companies\?q=ochre/);
    await expect(page.locator(".directory-card")).toHaveCount(1);
    await expect(page.locator(".directory-card")).toContainText("Ochre Analytics");
    await page.getByRole("link", { name: "A to Z" }).click();
    await expect(page).toHaveURL(/sort=name/);
    await expect(page.locator(".directory-card")).toHaveCount(1);
  });

  test("index and company page list open roles", async ({ page }) => {
    await page.goto("/companies");
    await page.getByRole("link", { name: /Fernwood Labs/ }).click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Fernwood Labs");
    await expect(page.locator(".company-meta")).toContainText("4 open roles");
    await expect(page.locator(".job-card-title")).toHaveCount(4);
    // Hiring pace, from the same open roles.
    const glance = page.locator(".company-stats");
    await expect(
      glance.locator("div", { hasText: "new in 30 days" }).getByRole("definition"),
    ).toHaveText("4");
    await expect(
      glance.locator("div", { hasText: "longest-open role" }).getByRole("definition"),
    ).toHaveText(/^\d+ days?$/);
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
      await openJobFromResults(page, "Senior Backend Engineer");
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      // Next streams metadata for dynamic pages; wait for the <title> before auditing.
      await expect(page).toHaveTitle(/Senior Backend Engineer/);
      expect(await audit(page)).toEqual([]);
    });
  });
}

test("? lists the keyboard shortcuts", async ({ page }) => {
  await page.goto("/jobs?q=engineer");
  await page.locator("body").press("?");
  const dialog = page.getByRole("dialog", { name: "Keyboard shortcuts" });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText("Jump to the search box")).toBeVisible();
  await expect(dialog.getByText("Next or previous job (wide screens)")).toBeVisible();
  expect(await audit(page)).toEqual([]);
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();

  // Typing "?" in the search box types it, it doesn't open the list.
  const box = page.getByLabel("Role or skill");
  await box.fill("");
  await box.press("?");
  await expect(dialog).toBeHidden();
  await expect(box).toHaveValue("?");
});

test("the selected job links to the shortcuts on wide screens", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop", "the selected-job pane is wide screens only");
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/jobs?q=engineer");
  await page
    .getByRole("complementary", { name: "Selected job" })
    .getByRole("button", { name: "Keyboard shortcuts" })
    .click();
  const dialog = page.getByRole("dialog", { name: "Keyboard shortcuts" });
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Close" }).click();
  await expect(dialog).toBeHidden();
});

test("a company page lists similar companies hiring for the same skills", async ({
  page,
}, info) => {
  // The demo companies barely overlap, so for a moment a Sage role also asks for two of
  // Fernwood's top skills. Editing a role (not adding one) keeps the open-job counts other tests
  // check; desktop only, so the two projects don't edit it at once.
  test.skip(info.project.name !== "desktop", "edits shared demo data");
  const extra = " Also: AppSec and accessibility reviews.";
  const sre = sql`title = 'Site Reliability Engineer' and company_id = (select id from companies where domain = 'sage.example')`;
  await withDb((db) =>
    db.execute(sql`
      update jobs set description_text = description_text || ${extra}
      where ${sre} and position(${extra} in description_text) = 0
    `),
  );
  try {
    await page.goto("/companies/fernwood.example");
    const section = page.getByRole("region", { name: "Similar companies hiring" });
    await expect(section).toBeVisible();
    const sage = section.getByRole("listitem").filter({ hasText: "Sage" });
    await expect(sage).toContainText("1 matching role · asks for Accessibility, AppSec");
    expect(await audit(page)).toEqual([]);
    await sage.getByRole("link").click();
    await expect(page).toHaveURL(/\/companies\/sage\.example$/);
  } finally {
    await withDb((db) =>
      db.execute(
        sql`update jobs set description_text = replace(description_text, ${extra}, '') where ${sre}`,
      ),
    );
  }
});

test("a job page copies its own link", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto("/jobs?q=senior+backend");
  await openJobFromResults(page, "Senior Backend Engineer");
  const url = page.url();
  await page.getByRole("button", { name: "Copy job link" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Link copied." })).toBeVisible();
  // The canonical link, on the site's own origin.
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  expect(new URL(copied).pathname).toBe(new URL(url).pathname);
  expect(await audit(page)).toEqual([]);
});
