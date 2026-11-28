import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { completeSignIn, freshEmail, signIn, WCAG } from "./helpers";

test.describe("saved jobs", () => {
  test("saving while signed out asks you to sign in, then brings you back to the job", async ({
    page,
  }, info) => {
    await page.goto("/jobs?q=senior+backend");
    await page.getByRole("link", { name: "Senior Backend Engineer" }).click();
    await expect(page).toHaveURL(/\/jobs\/[0-9a-f-]{36}\//);
    const jobUrl = page.url();
    await page.getByRole("button", { name: "Save Senior Backend Engineer" }).click();
    await expect(page).toHaveURL(/\/signin\?next=/);
    await completeSignIn(page, freshEmail(info));
    await expect(page).toHaveURL(jobUrl);
    await page.getByRole("button", { name: "Save Senior Backend Engineer" }).click();
    await expect(
      page.getByRole("button", { name: /Saved: Senior Backend Engineer/ }),
    ).toHaveAttribute("aria-pressed", "true");

    await page
      .getByRole("navigation", { name: "Main" })
      .getByRole("link", { name: "Saved" })
      .click();
    await expect(page.locator(".job-card-title")).toHaveText(["Senior Backend Engineer"]);
    await page.getByRole("button", { name: /Saved: Senior Backend Engineer/ }).click();
    await expect(page.getByRole("heading", { name: "Nothing saved yet" })).toBeVisible();
  });

  test("results remember what you saved, and the data export includes it", async ({
    page,
  }, info) => {
    await signIn(page, freshEmail(info), "/jobs?q=engineer");
    await page.getByRole("button", { name: "Save Frontend Engineer" }).click();
    await expect(page).toHaveURL(/\/jobs\?q=engineer/);
    await expect(page.getByRole("button", { name: /Saved: Frontend Engineer/ })).toBeVisible();
    await expect(page.getByRole("button", { name: "Save Staff Platform Engineer" })).toBeVisible();
    const data = (await (await page.request.get("/account/export")).json()) as {
      savedJobs: unknown[];
    };
    expect(data.savedJobs).toHaveLength(1);
  });
});

test.describe("saved searches", () => {
  test("save a search with alerts, change the frequency, then remove it", async ({
    page,
  }, info) => {
    await signIn(page, freshEmail(info), "/jobs?q=engineer&remote=remote");
    await page.getByLabel("Email me new jobs for this search").selectOption("daily");
    await page.getByRole("button", { name: "Save search" }).click();
    await expect(page).toHaveURL(/\/saved\?tab=searches&saved=new/);
    await expect(page.getByRole("status")).toHaveText(
      "Search saved. We’ll email you when new jobs match.",
    );
    const row = page.locator(".saved-search").first();
    await expect(row.getByRole("link")).toHaveText("engineer · Remote");
    await expect(row).toContainText("Emails daily");
    // Saving the same search again updates it rather than adding a second.
    await page.goto("/jobs?q=engineer&remote=remote&page=1");
    await page.getByRole("button", { name: "Save search" }).click();
    await expect(page.locator(".saved-search")).toHaveCount(1);
    await expect(page.locator(".saved-search").first()).toContainText("Emails weekly");

    await page.getByLabel("Email alerts for engineer · Remote").selectOption("none");
    await page.getByRole("button", { name: "Update" }).click();
    await expect(page.locator(".saved-search").first()).toContainText("Alerts off");
    await page.locator(".saved-search").first().getByRole("link").click();
    await expect(page).toHaveURL(/\/jobs\?q=engineer&remote=remote$/);
    await page.goto("/saved?tab=searches");
    await page.getByRole("button", { name: "Remove saved search: engineer · Remote" }).click();
    await expect(page.getByRole("heading", { name: "No saved searches yet" })).toBeVisible();
  });
});

test.describe("profile", () => {
  test("save preferences and build blocks", async ({ page }, info) => {
    await signIn(page, freshEmail(info), "/profile");
    await page.getByLabel("Headline").fill("Data engineer who builds pipelines analysts trust");
    await page.getByLabel("Target roles").fill("Data engineer, Analytics engineer");
    await page.getByLabel("Salary floor (USD a year)").fill("150,000");
    await page.getByLabel("Work arrangement").selectOption("hybrid");
    await page.getByLabel("Let verified recruiters find my profile").check();
    await page.getByRole("button", { name: "Save preferences" }).click();
    await expect(page.getByRole("status")).toHaveText("Preferences saved.");
    await expect(page.getByLabel("Salary floor (USD a year)")).toHaveValue("150,000");
    await expect(
      page.getByText("Verified recruiters can see your blocks, never your salary floor."),
    ).toBeVisible();

    const form = page.locator("#add-block");
    await form.getByLabel("Role or project").fill("Senior Data Engineer");
    await form.getByLabel("Company or context").fill("Brightline Retail");
    await form.getByLabel("Started").fill("2023-01");
    await form
      .getByLabel("Outcomes, one per line")
      .fill("Cut warehouse cost 38%\nBuilt the claims pipeline");
    await form.getByLabel("Skills used").fill("Python, SQL, dbt");
    await form.getByRole("button", { name: "Add block" }).click();
    await expect(page.getByRole("status")).toHaveText("Block added.");
    const block = page.locator(".block-card").first();
    await expect(block.getByRole("heading")).toHaveText("Senior Data Engineer");
    await expect(block).toContainText("Brightline Retail · Experience · Jan 2023 – now");
    await expect(
      block
        .getByRole("list", { name: "Skills used in Senior Data Engineer" })
        .getByRole("listitem"),
    ).toHaveText(["dbt", "Python", "SQL"]);

    // Dates the wrong way round are refused with a clear message.
    await form.getByLabel("Role or project").fill("Time traveller");
    await form.getByLabel("Started").fill("2024-05");
    await form.getByLabel("Ended").fill("2023-01");
    await form.getByRole("button", { name: "Add block" }).click();
    await expect(form.getByRole("alert")).toHaveText("The end date is before the start date");

    await page.getByRole("button", { name: "Remove block: Senior Data Engineer" }).click();
    await expect(page.getByText("No blocks yet.")).toBeVisible();
  });
});

for (const colorScheme of ["light", "dark"] as const) {
  test.describe(`${colorScheme} theme accessibility`, () => {
    test.use({ colorScheme });
    test("saved, searches and profile have no WCAG 2.2 AA violations", async ({ page }, info) => {
      await signIn(page, freshEmail(info), "/jobs?q=engineer");
      await page.getByRole("button", { name: "Save Frontend Engineer" }).click();
      expect((await new AxeBuilder({ page }).withTags(WCAG).analyze()).violations).toEqual([]);
      await page.getByRole("button", { name: "Save search" }).click();
      for (const path of ["/saved", "/saved?tab=searches", "/profile"]) {
        await page.goto(path);
        expect((await new AxeBuilder({ page }).withTags(WCAG).analyze()).violations, path).toEqual(
          [],
        );
      }
    });
  });
}
