import { expect, test, type Browser, type Page, type TestInfo } from "@playwright/test";
import { audit, freshEmail, signIn, withDb } from "./helpers";

// Candidate search, outreach (templates, opens, reasons), sharing contact details, export,
// outcomes and the company page, against the demo company Fernwood Labs.

const unique = () => `${Date.now().toString(36)}${Math.floor(Math.random() * 1e6).toString(36)}`;
const ROLE = "Senior Backend Engineer";

async function another(browser: Browser, info: TestInfo): Promise<Page> {
  const { baseURL, viewport, userAgent, deviceScaleFactor, isMobile, hasTouch } = info.project.use;
  const context = await browser.newContext({
    baseURL: baseURL ?? "",
    ...(viewport ? { viewport } : {}),
    ...(userAgent ? { userAgent } : {}),
    ...(deviceScaleFactor ? { deviceScaleFactor } : {}),
    ...(isMobile ? { isMobile } : {}),
    ...(hasTouch ? { hasTouch } : {}),
  });
  return context.newPage();
}

async function openCandidate(
  browser: Browser,
  info: TestInfo,
  headline: string,
  place = "Boise, ID",
) {
  const page = await another(browser, info);
  const email = freshEmail(info);
  await signIn(page, email, "/profile");
  await page.getByLabel("Headline").fill(headline);
  await page.getByLabel("Locations").fill(place);
  await page.getByLabel(/^Open to work/).check();
  await page.getByRole("button", { name: "Save preferences" }).click();
  await expect(page.getByRole("status")).toHaveText("Preferences saved.");
  const form = page.locator("#add-block");
  await form.getByLabel("Role or project").fill("Platform Engineer");
  await form.getByLabel("Company or context").fill("Sage Payments");
  await form.getByLabel("Outcomes, one per line").fill("Moved billing events to Kafka");
  await form.getByLabel("Skills used").fill("Go, PostgreSQL, Kafka");
  await form.getByRole("button", { name: "Add milestone" }).click();
  await expect(page.getByRole("status")).toHaveText("Milestone added.");
  return { page, email };
}

async function recruiter(page: Page, email: string) {
  await signIn(page, email, "/employers/claim");
  await page.getByRole("button", { name: "Claim Fernwood Labs" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Fernwood Labs");
}

async function inviteFromRole(page: Page, headline: string, template?: string) {
  await page
    .getByRole("navigation", { name: "Employer" })
    .getByRole("link", { name: "Roles" })
    .click();
  await page
    .locator(".roles .role")
    .filter({ hasText: ROLE })
    .getByRole("link", { name: ROLE, exact: true })
    .click();
  const card = page.locator(".cand").filter({ hasText: headline });
  await card.getByText("Invite to apply").click();
  if (template) await card.getByLabel("Start from a template").selectOption({ label: template });
  await card.getByRole("button", { name: /^Send invite/ }).click();
  await expect(page.getByRole("status").first()).toContainText("Invite sent.");
}

test("a recruiter searches everyone open to work, shortlists and saves the search", async ({
  page,
  browser,
}, info) => {
  const tag = unique();
  const place = `Tagtown ${tag}`;
  const headline = `Event streaming engineer ${tag}`;
  const candidate = await openCandidate(browser, info, headline, place);
  await candidate.page.close();

  await recruiter(page, `search-${tag}@fernwood.example`);
  await page
    .getByRole("navigation", { name: "Employer" })
    .getByRole("link", { name: "Find candidates" })
    .click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Find candidates");
  await page.getByRole("textbox", { name: "Skills" }).fill("Kafka, Go");
  await page.getByLabel("Place").fill(place);
  await page.getByRole("button", { name: "Search", exact: true }).click();
  await expect(page.locator(".talent-count")).toHaveText("1 person open to work matches.");
  const card = page.locator(".cand").filter({ hasText: headline });
  await expect(card.locator(".cand-score")).toContainText("100%");
  expect(await page.content()).not.toContain(candidate.email);
  expect(await audit(page)).toEqual([]);

  await card.getByLabel(/Role to shortlist/).selectOption({ label: ROLE });
  await card.getByRole("button", { name: /^Shortlist/ }).click();
  await expect(page.getByRole("status").first()).toHaveText("Added to the shortlist.");
  await expect(page.locator(".cand").filter({ hasText: headline })).toContainText(
    `In your pipeline: ${ROLE} (Shortlisted)`,
  );

  await page.getByLabel("Name this search").fill(`Streaming in ${place}`);
  await page.getByRole("button", { name: "Save search" }).click();
  await expect(page.getByRole("status").first()).toContainText("Search saved.");
  await page.goto("/employers/candidates");
  await page
    .locator(".saved-talent")
    .getByRole("link", { name: `Streaming in ${place}` })
    .click();
  await expect(page.getByLabel("Place")).toHaveValue(place);
  await expect(page.locator(".cand").filter({ hasText: headline })).toBeVisible();
});

test("templates, opens and reasons show how outreach lands", async ({ page, browser }, info) => {
  const tag = unique();
  const headline = `Queue whisperer ${tag}`;
  const { page: candidate } = await openCandidate(browser, info, headline);

  await recruiter(page, `out-${tag}@fernwood.example`);
  await page
    .getByRole("navigation", { name: "Employer" })
    .getByRole("link", { name: "Outreach" })
    .click();
  const title = `Warm ${tag}`;
  await page.getByLabel("Name").fill(title);
  await page
    .getByLabel("Note")
    .fill("Hi {first_name}, your work fits our {role} team at {company}.");
  await page.getByRole("button", { name: "Save template" }).click();
  await expect(page.getByRole("status").first()).toContainText("Template saved.");
  expect(await audit(page)).toEqual([]);

  await inviteFromRole(page, headline, title);

  // The candidate sees the filled-in note, opens it (the employer can tell) and says why not.
  await candidate.goto("/profile");
  await candidate.locator("#invitations").getByRole("link", { name: ROLE }).first().click();
  await expect(candidate.locator(".thread-note")).toContainText(`team at Fernwood Labs.`);
  await expect(candidate.locator(".thread-note")).toContainText(`fits our ${ROLE} team`);
  await candidate.getByLabel(/Not interested\? Saying why is optional/).selectOption("timing");
  await candidate.getByRole("button", { name: "Not interested" }).click();
  await expect(candidate.getByRole("status").first()).toContainText("not interested");
  await candidate.close();

  await page.goto("/employers/outreach");
  const row = page.locator(".outreach-table tbody tr").filter({ hasText: ROLE });
  await expect(row).toBeVisible();
  await expect(page.locator(".reasons")).toContainText("Not the right time");
  expect(await audit(page)).toEqual([]);
});

test("a hire is recorded, counted on the dashboard and shown on the company page", async ({
  page,
  browser,
}, info) => {
  test.skip(info.project.name === "mobile", "Changes company-wide totals; one project is enough.");
  const tag = unique();
  const headline = `Payments engineer ${tag}`;
  const { page: candidate, email } = await openCandidate(browser, info, headline);
  await recruiter(page, `hire-${tag}@fernwood.example`);
  await inviteFromRole(page, headline);

  // Interested, then they share their email: only now does the employer see it.
  await candidate.goto("/profile");
  await candidate.locator("#invitations").getByRole("link", { name: ROLE }).first().click();
  await candidate.getByRole("button", { name: "I’m interested" }).click();
  await candidate.getByRole("button", { name: "Share my email" }).click();
  await expect(candidate.getByRole("status").first()).toContainText("They can now email you");
  expect(await audit(candidate)).toEqual([]);

  await page.goto(
    page
      .url()
      .replace(/[?#].*$/, "")
      .replace(/\/?$/, "") + "/pipeline",
  );
  await page.locator(".pipe-card").filter({ hasText: headline }).locator(".pipe-card-name").click();
  await expect(page.locator(".contact-shared")).toContainText(email);

  // The export includes it, and stays out of formula territory.
  const exportPath = new URL(page.url()).pathname.replace(/\/candidates\/.*/, "/pipeline/export");
  const res = await page.request.get(`${exportPath}${new URL(page.url()).search}`);
  expect(res.headers()["content-type"]).toContain("text/csv");
  expect(await res.text()).toContain(email);

  // Record the hire on the role page.
  await page.goto(new URL(page.url()).pathname.replace(/\/candidates\/.*/, ""));
  const panel = page.locator("#outcome");
  await panel.getByText("Record how this role ended").click();
  await panel.getByLabel("Hired someone from samepath").check();
  const hiredId = await withDb(async (db) => {
    const { sql } = await import("drizzle-orm");
    const rows = await db.execute<{ id: string }>(sql`select id from users where email = ${email}`);
    return rows[0]?.id ?? "";
  });
  await panel.getByLabel("Who you hired from samepath").selectOption(hiredId);
  await panel.getByRole("button", { name: "Record outcome" }).click();
  await expect(page.getByRole("status").first()).toHaveText("Outcome recorded.");
  await expect(page.locator("#outcome")).toContainText("Filled through samepath");

  await page.goto("/employers/dashboard");
  await expect(page.locator(".kpis").filter({ hasText: "Hired through samepath" })).toBeVisible();

  // The company writes its description; the public page shows it with the measured facts.
  await page
    .getByRole("navigation", { name: "Employer" })
    .getByRole("link", { name: "Company page" })
    .click();
  const about = `We build tools for small clinics. ${tag}`;
  await page.getByLabel("About Fernwood Labs").fill(about);
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("status").first()).toContainText("Saved.");
  expect(await audit(page)).toEqual([]);
  await page.goto("/companies/fernwood.example");
  await expect(page.locator(".company-about")).toContainText(about);
  await expect(page.locator(".company-about .company-facts")).toContainText(
    "Hired through samepath",
  );
  expect(await audit(page)).toEqual([]);
  await candidate.close();
});

test("hiring pages are for the hiring team only", async ({ page }) => {
  await signIn(page, `nobody-${unique()}@example.org`, "/account");
  for (const path of ["/employers/candidates", "/employers/outreach", "/employers/company"]) {
    await page.goto(path);
    await expect(page).toHaveURL(/\/employers\/claim/);
  }
});
