import { expect, test } from "@playwright/test";
import { completeSignIn, freshEmail, signIn, audit, openJobFromResults } from "./helpers";

test.describe("saved jobs", () => {
  test("saving while signed out asks you to sign in, then brings you back to the job", async ({
    page,
  }, info) => {
    await page.goto("/jobs?q=senior+backend");
    await openJobFromResults(page, "Senior Backend Engineer");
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
    await expect(row.getByRole("link", { name: "engineer · Remote", exact: true })).toHaveText(
      "engineer · Remote",
    );
    await expect(row).toContainText("Emails daily");
    // Saving the same search again updates it rather than adding a second.
    await page.goto("/jobs?q=engineer&remote=remote&page=1");
    await page.getByRole("button", { name: "Save search" }).click();
    await expect(page.locator(".saved-search")).toHaveCount(1);
    await expect(page.locator(".saved-search").first()).toContainText("Emails weekly");

    await page.getByLabel("Email alerts for engineer · Remote").selectOption("none");
    await page.getByRole("button", { name: "Update" }).click();
    await expect(page.locator(".saved-search").first()).toContainText("Alerts off");
    await page
      .locator(".saved-search")
      .first()
      .getByRole("link", { name: "engineer · Remote", exact: true })
      .click();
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
    await page.getByLabel(/^Open to work/).check();
    await page.getByRole("button", { name: "Save preferences" }).click();
    await expect(page.getByRole("status")).toHaveText("Preferences saved.");
    await expect(page.getByLabel("Salary floor (USD a year)")).toHaveValue("150,000");
    await expect(
      page.getByText(/Verified employers can see your milestones, skills and verification/),
    ).toBeVisible();

    const form = page.locator("#add-block");
    await form.getByLabel("Role or project").fill("Senior Data Engineer");
    await form.getByLabel("Company or context").fill("Brightline Retail");
    await form.getByLabel("Started").fill("2023-01");
    await form
      .getByLabel("Outcomes, one per line")
      .fill("Cut warehouse cost 38%\nBuilt the claims pipeline");
    await form.getByLabel("Skills used").fill("Python, SQL, dbt");
    await form.getByRole("button", { name: "Add milestone" }).click();
    await expect(page.getByRole("status")).toHaveText("Milestone added.");
    const block = page.locator(".block-card").first();
    await expect(block.getByRole("heading")).toHaveText("Senior Data Engineer");
    await expect(block).toContainText("Brightline Retail · Work · Jan 2023 – now");
    await expect(
      block
        .getByRole("list", { name: "Skills used in Senior Data Engineer" })
        .getByRole("listitem"),
    ).toHaveText(["dbt", "Python", "SQL"]);

    // Dates the wrong way round are refused with a clear message.
    await form.getByLabel("Role or project").fill("Time traveller");
    await form.getByLabel("Started").fill("2024-05");
    await form.getByLabel("Ended").fill("2023-01");
    await form.getByRole("button", { name: "Add milestone" }).click();
    await expect(form.getByRole("alert")).toHaveText("The end date is before the start date");

    await page.getByRole("button", { name: "Remove milestone: Senior Data Engineer" }).click();
    await expect(page.getByText("No milestones yet.")).toBeVisible();
  });
});

test.describe("skill growth", () => {
  test("suggests AI, certification and learning ideas for the skills in milestones", async ({
    page,
  }, info) => {
    await signIn(page, freshEmail(info), "/profile");
    await expect(page.locator("#grow")).toHaveCount(0);
    const form = page.locator("#add-block");
    await form.getByLabel("Role or project").fill("Data Analyst");
    await form.getByLabel("Skills used").fill("SQL, Kubernetes");
    await form.getByRole("button", { name: "Add milestone" }).click();
    await expect(page.getByRole("status")).toHaveText("Milestone added.");

    const grow = page.locator("#grow");
    await expect(grow.getByRole("heading", { level: 2 })).toHaveText("Make your skills go further");
    const k8s = grow
      .getByRole("listitem")
      .filter({ has: page.getByRole("heading", { name: "Kubernetes" }) })
      .first();
    await expect(k8s.locator(".grow-idea")).toHaveCount(3);
    await expect(
      k8s.getByRole("link", { name: /^Certified Kubernetes Administrator/ }),
    ).toHaveAttribute("target", "_blank");

    // Finishing a certification: the link fills the add-block form as a learning block.
    await k8s
      .getByRole("link", {
        name: /Done it\? Add it as a milestone\s?: Certified Kubernetes Administrator/,
      })
      .click();
    await expect(form.getByLabel("Kind")).toHaveValue("certification");
    await expect(form.getByLabel("Role or project")).toHaveValue(
      "Certified Kubernetes Administrator (CKA)",
    );
    await expect(form.getByLabel("Skills used")).toHaveValue("Kubernetes");
    await form.getByRole("button", { name: "Add milestone" }).click();
    await expect(page.getByRole("status")).toHaveText("Milestone added.");
    await expect(
      grow
        .getByRole("listitem")
        .filter({ has: page.getByRole("heading", { name: "Kubernetes" }) })
        .first(),
    ).toContainText("On your profile");
    expect(await audit(page)).toEqual([]);
  });
});

for (const colorScheme of ["light", "dark"] as const) {
  test.describe(`${colorScheme} theme accessibility`, () => {
    test.use({ colorScheme });
    test("saved, searches and profile have no WCAG 2.2 AA violations", async ({ page }, info) => {
      await signIn(page, freshEmail(info), "/jobs?q=engineer");
      await page.getByRole("button", { name: "Save Frontend Engineer" }).click();
      expect(await audit(page)).toEqual([]);
      await page.getByRole("button", { name: "Save search" }).click();
      for (const path of ["/saved", "/saved?tab=searches", "/saved?tab=applications", "/profile"]) {
        await page.goto(path);
        expect(await audit(page), path).toEqual([]);
      }
    });
  });
}

test.describe("hidden companies", () => {
  test("hide a company straight from a search result", async ({ page }, info) => {
    await signIn(page, freshEmail(info), "/jobs?q=engineer");
    const fernwoodCards = page.locator(".job-card").filter({ hasText: "Fernwood Labs" });
    await expect(fernwoodCards.first()).toBeVisible();
    expect(await audit(page)).toEqual([]);

    await page.getByRole("button", { name: "Hide company: Fernwood Labs" }).first().click();
    await expect(page).toHaveURL(/\/jobs\?q=engineer&hidden=1$/);
    await expect(page.locator(".job-card").first()).toBeVisible();
    await expect(fernwoodCards).toHaveCount(0);
    await expect(page.getByRole("link", { name: "1 company hidden" })).toBeVisible();

    // Searching for the company by name still lists it, without the button.
    await page.goto("/jobs?company=fernwood.example");
    await expect(fernwoodCards.first()).toBeVisible();
    await expect(page.getByRole("button", { name: /^Hide company:/ })).toHaveCount(0);
  });

  test("hide a company from your searches, then bring it back", async ({ page }, info) => {
    await signIn(page, freshEmail(info), "/companies/fernwood.example");
    const fernwoodCards = page.locator(".job-card").filter({ hasText: "Fernwood Labs" });

    await page.getByRole("button", { name: "Hide from my job searches: Fernwood Labs" }).click();
    await expect(page).toHaveURL(/\/companies\/fernwood\.example\?hidden=1/);
    await expect(page.getByText("Hidden from your searches, feed and alerts.")).toBeVisible();
    // Its own page still lists its jobs.
    await expect(page.locator(".job-card").first()).toBeVisible();
    expect(await audit(page)).toEqual([]);

    await page.goto("/jobs?q=engineer");
    await expect(page.locator(".job-card").first()).toBeVisible();
    await expect(fernwoodCards).toHaveCount(0);
    // The home feed leaves it out too.
    await page.goto("/?feed=latest");
    await expect(page.locator(".job-card").first()).toBeVisible();
    await expect(fernwoodCards).toHaveCount(0);
    await expect(page.locator(".feed-moment").filter({ hasText: "Fernwood Labs" })).toHaveCount(0);

    await page.goto("/jobs?q=engineer");
    await page.getByRole("link", { name: "1 company hidden" }).click();
    await expect(page).toHaveURL(/\/account#hidden$/);
    const section = page.locator("#hidden");
    await expect(section.getByRole("link", { name: "Fernwood Labs" })).toBeVisible();
    expect(await audit(page)).toEqual([]);

    await section.getByRole("button", { name: "Show again: Fernwood Labs" }).click();
    await expect(page).toHaveURL(/\/account\?hidden=0#hidden$/);
    await expect(section).toContainText("None.");
    await page.goto("/jobs?q=engineer");
    await expect(fernwoodCards.first()).toBeVisible();
    await expect(page.getByRole("link", { name: /hidden$/ })).toHaveCount(0);
    await page.goto("/?feed=latest");
    await expect(fernwoodCards.first()).toBeVisible();
  });
});
