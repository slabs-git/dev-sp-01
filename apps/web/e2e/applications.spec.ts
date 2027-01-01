import { expect, test } from "@playwright/test";
import { sql } from "drizzle-orm";
import { audit, freshEmail, openJobFromResults, signIn, withDb } from "./helpers";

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

  // A private note: folded away until asked for, then shown as text under the card.
  const noteBox = page.getByLabel("Note for Senior Backend Engineer");
  await expect(noteBox).toBeHidden();
  await row.getByText("Add a private note").click();
  await noteBox.fill("  Spoke to Priya. Panel interview next Tuesday.  ");
  await row.getByRole("button", { name: "Save note" }).click();
  await expect(row.locator(".app-note-text")).toHaveText(
    "Your note: Spoke to Priya. Panel interview next Tuesday.",
  );
  await expect(row.locator(".sw-badge").last()).toHaveText("Interviewing");
  await expect(row.getByText("Edit note")).toBeVisible();

  const data = (await (await page.request.get("/account/export")).json()) as {
    applications: { stage: string; note: string | null }[];
  };
  expect(data.applications).toMatchObject([
    { stage: "interviewing", note: "Spoke to Priya. Panel interview next Tuesday." },
  ]);

  // The job page's tracker box shows the same note; saving it empty clears it.
  await page.goto(jobUrl);
  const tracker = page.getByRole("region", { name: "Your application" });
  await expect(tracker.locator(".app-note-text")).toContainText("Panel interview next Tuesday.");
  await tracker.getByText("Edit note").click();
  await tracker.getByLabel("Note for Senior Backend Engineer").fill("");
  await tracker.getByRole("button", { name: "Save note" }).click();
  await expect(tracker.locator(".app-note-text")).toHaveCount(0);
  await expect(tracker.getByText("Add a private note")).toBeVisible();
  await page.goto("/saved?tab=applications");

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

test("answers to common questions are saved once and copied from a job page", async ({
  page,
  context,
}, info) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]).catch(() => undefined);
  await signIn(page, freshEmail(info), "/saved?tab=applications");
  const answers = page.getByRole("region", { name: "Answers you reuse" });
  await expect(answers).toContainText("Not set up yet");
  // Before any answer the form is open, fields aligned under their labels.
  await answers.getByLabel("Tell us about yourself").fill("Backend engineer, eight years in Go.");
  await answers.getByLabel("What pay are you looking for?").fill("$160k to $180k");
  expect(await audit(page)).toEqual([]);
  await answers.getByRole("button", { name: "Save answers" }).click();
  await expect(page.getByRole("status").first()).toHaveText("Answers saved.");
  await expect(answers).toContainText("2 of 6 answered");
  await expect(answers.getByLabel("What pay are you looking for?")).toHaveValue("$160k to $180k");

  await page.goto("/jobs?q=senior+backend");
  await openJobFromResults(page, "Senior Backend Engineer");
  await page.getByText("Your answers to common questions").click();
  const list = page.locator(".answers-copy-list li");
  await expect(list).toHaveCount(2);
  await expect(list.first()).toContainText("Backend engineer, eight years in Go.");
  await page.getByRole("button", { name: "Copy answer: Tell us about yourself" }).click();
  await expect(list.first().getByRole("status")).toHaveText(/Copied\.|Select the text/);
  expect(await audit(page)).toEqual([]);

  // Clearing an answer drops it.
  await page.goto("/saved?tab=applications");
  await answers.getByText("Edit answers").click();
  await answers.getByLabel("What pay are you looking for?").fill("");
  await answers.getByRole("button", { name: "Save answers" }).click();
  await expect(answers).toContainText("1 of 6 answered");
});

test("an application with no word for a week suggests a check-in note to copy", async ({
  page,
}, info) => {
  const email = freshEmail(info);
  await signIn(page, email, "/jobs?q=senior+backend");
  await openJobFromResults(page, "Senior Backend Engineer");
  await page.getByRole("button", { name: "I applied: track Senior Backend Engineer" }).click();
  await expect(page.getByText(/You applied/)).toBeVisible();

  // Fresh applications get no nudge.
  await page.goto("/saved?tab=applications");
  const row = page.locator(".tracked-job");
  await expect(row.locator(".job-card-title")).toHaveText("Senior Backend Engineer");
  await expect(row.locator(".follow-up")).toHaveCount(0);

  await withDb((db) =>
    db.execute(sql`
      update applications set applied_at = now() - interval '9 days', updated_at = now() - interval '9 days'
      where user_id = (select id from users where lower(email) = lower(${email}))
    `),
  );
  await page.reload();
  await expect(page.locator(".app-summary")).toHaveText(
    "1 waiting to hear back (1 for over a week)",
  );
  const nudge = row.locator(".follow-up");
  await nudge.getByText("No word in 9 days. Send a short check-in?").click();
  await expect(nudge.locator(".app-note-text")).toContainText(
    "I applied for the Senior Backend Engineer role at",
  );
  await expect(
    nudge.getByRole("button", { name: "Copy check-in note for Senior Backend Engineer" }),
  ).toBeVisible();
  expect(await audit(page)).toEqual([]);

  // The job page's tracker box offers the same check-in.
  await row.locator(".job-card-title a").click();
  const tracker = page.getByRole("region", { name: "Your application" });
  await tracker.getByText("No word in 9 days. Send a short check-in?").click();
  await expect(tracker.locator(".follow-up .app-note-text")).toContainText(
    "I applied for the Senior Backend Engineer role at",
  );
  await page.goto("/saved?tab=applications");

  // Moving the application on clears the nudge.
  await page
    .getByLabel("Application stage for Senior Backend Engineer")
    .selectOption("interviewing");
  await Promise.all([
    page.waitForResponse((r) => r.request().method() === "POST"),
    row.getByRole("button", { name: "Update" }).click(),
  ]);
  await expect(row.locator(".sw-badge").last()).toHaveText("Interviewing");
  await expect(row.locator(".follow-up")).toHaveCount(0);
  await expect(page.locator(".app-summary")).toHaveText("1 interviewing");
});

test("search results mark jobs you already track, with their stage", async ({ page }, info) => {
  await signIn(page, freshEmail(info), "/jobs?q=senior+backend");
  const card = page.locator(".job-card", { hasText: "Senior Backend Engineer" }).first();
  await expect(card.locator(".job-card-applied")).toHaveCount(0);
  await openJobFromResults(page, "Senior Backend Engineer");
  await page.getByRole("button", { name: "I applied: track Senior Backend Engineer" }).click();
  await expect(page.getByText(/You applied/)).toBeVisible();

  await page.goto("/jobs?q=senior+backend");
  await expect(card.locator(".job-card-applied")).toHaveText("Your application: Applied");
  expect(await audit(page)).toEqual([]);
  // Other people never see it.
  await page.context().clearCookies();
  await page.reload();
  await expect(card.locator(".job-card-applied")).toHaveCount(0);
});

test("home page lists the jobs you opened lately", async ({ page }, info) => {
  await signIn(page, freshEmail(info), "/");
  await expect(page.getByRole("heading", { name: "Recently viewed" })).toHaveCount(0);
  await page.goto("/jobs?q=senior+backend");
  await openJobFromResults(page, "Senior Backend Engineer");
  await expect(
    page.getByRole("heading", { level: 1, name: "Senior Backend Engineer" }),
  ).toBeVisible();

  // The view is recorded after the page is sent, so give it a moment.
  await expect(async () => {
    await page.goto("/");
    const panel = page.getByRole("region", { name: "Recently viewed" });
    await expect(panel.getByRole("link", { name: "Senior Backend Engineer" })).toBeVisible({
      timeout: 1000,
    });
  }).toPass({ timeout: 10_000 });
  expect(await audit(page)).toEqual([]);
  await page.getByRole("region", { name: "Recently viewed" }).getByRole("link").first().click();
  await expect(
    page.getByRole("heading", { level: 1, name: "Senior Backend Engineer" }),
  ).toBeVisible();
});

test("search can hide the jobs you already track", async ({ page }, info) => {
  await page.goto("/jobs?q=senior+backend");
  await expect(page.getByLabel("Hide jobs I track")).toHaveCount(0); // signed out: nothing to hide
  await signIn(page, freshEmail(info), "/jobs?q=senior+backend");
  await openJobFromResults(page, "Senior Backend Engineer");
  await page.getByRole("button", { name: "I applied: track Senior Backend Engineer" }).click();
  await expect(page.getByText(/You applied/)).toBeVisible();

  await page.goto("/jobs?q=senior+backend");
  const tracked = page.locator(".job-card-title a", { hasText: /^Senior Backend Engineer$/ });
  await expect(tracked).not.toHaveCount(0);
  await page.getByLabel("Hide jobs I track").check();
  await expect(page).toHaveURL(/untracked=1/);
  await expect(tracked).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Remove Hiding jobs you track" })).toBeVisible();
  expect(await audit(page)).toEqual([]);
  await page.getByRole("link", { name: "Remove Hiding jobs you track" }).click();
  await expect(tracked).not.toHaveCount(0);
});

test("company pages and saved jobs show the stage of jobs you track", async ({ page }, info) => {
  await signIn(page, freshEmail(info), "/jobs?q=senior+backend");
  await openJobFromResults(page, "Senior Backend Engineer");
  await page.getByRole("button", { name: "I applied: track Senior Backend Engineer" }).click();
  await expect(page.getByText(/You applied/)).toBeVisible();
  await page.getByRole("button", { name: "Save Senior Backend Engineer" }).first().click();
  await expect(
    page.getByRole("button", { name: /^Saved: Senior Backend Engineer/ }).first(),
  ).toBeVisible();
  const companyHref = await page
    .locator('main a[href^="/companies/"]')
    .first()
    .getAttribute("href");
  expect(companyHref).toBeTruthy();

  const card = (title: string) =>
    page.locator(".job-card").filter({
      has: page.locator(".job-card-title a", { hasText: new RegExp(`^${title}$`) }),
    });
  await page.goto(companyHref!);
  await expect(card("Senior Backend Engineer").locator(".job-card-applied")).toHaveText(
    "Your application: Applied",
  );
  expect(await audit(page)).toEqual([]);

  await page.goto("/saved");
  await expect(card("Senior Backend Engineer").locator(".job-card-applied")).toHaveText(
    "Your application: Applied",
  );
});

test("the Applications tab downloads your tracker as a spreadsheet", async ({ page }, info) => {
  await signIn(page, freshEmail(info), "/jobs?q=senior+backend");
  await openJobFromResults(page, "Senior Backend Engineer");
  await page.getByRole("button", { name: "I applied: track Senior Backend Engineer" }).click();
  await expect(page.getByText(/You applied/)).toBeVisible();

  await page.goto("/saved?tab=applications");
  const download = page.getByRole("link", { name: "Download CSV" });
  await expect(download).toHaveAttribute("href", "/saved/applications/export");
  const res = await page.request.get("/saved/applications/export");
  expect(res.status()).toBe(200);
  expect(res.headers()["content-type"]).toContain("text/csv");
  expect(res.headers()["content-disposition"]).toMatch(
    /attachment; filename="samepath-applications-\d{4}-\d{2}-\d{2}\.csv"/,
  );
  const lines = (await res.text())
    .replace(/^\uFEFF/, "")
    .trim()
    .split("\r\n");
  expect(lines[0]).toBe(
    "Job title,Company,Location,Stage,Applied,Last update,Interview,Job status,Note,Link",
  );
  expect(lines).toHaveLength(2);
  expect(lines[1]).toMatch(
    /^Senior Backend Engineer,.*,Applied,\d{4}-\d{2}-\d{2},\d{4}-\d{2}-\d{2},,Open,,http.*\/jobs\//,
  );
  expect(await audit(page)).toEqual([]);

  // Signed out, there is nothing to download.
  await page.context().clearCookies();
  expect((await page.request.get("/saved/applications/export")).status()).toBe(401);
});

test("a closed saved job points to similar open roles", async ({ page }, info) => {
  const email = freshEmail(info);
  await signIn(page, email, "/jobs?q=senior+backend");
  await openJobFromResults(page, "Senior Backend Engineer");
  const id = /\/jobs\/([0-9a-f-]{36})\//.exec(page.url())![1]!;
  // A saved copy of the same role that closed yesterday, for this person only.
  const twin = `e2e-closed-saved-${info.project.name}-${Date.now()}`;
  await withDb(async (db) => {
    await db.execute(sql`
      insert into jobs (company_id, source_id, external_id, title, normalized_title,
        description_html, description_text, apply_url, fingerprint, first_seen_at, closed_at)
      select company_id, source_id, ${twin}, title, normalized_title, '', '', apply_url,
        ${twin}, now() - interval '30 days', now() - interval '1 day'
      from jobs where id = ${id}
    `);
    await db.execute(sql`
      insert into saved_jobs (user_id, job_id)
      select u.id, j.id from users u, jobs j where u.email = ${email} and j.external_id = ${twin}
    `);
  });
  try {
    await page.goto("/saved");
    const card = page.locator(".job-card").filter({ hasText: "Closed" });
    await expect(card).toHaveCount(1);
    const link = card.getByRole("link", {
      name: "See similar open roles to Senior Backend Engineer",
    });
    await expect(link).toHaveAttribute("href", "/jobs?q=Senior%20Backend%20Engineer");
    expect(await audit(page)).toEqual([]);
    await link.click();
    await expect(page).toHaveURL(/\/jobs\?q=Senior(%20|\+)Backend(%20|\+)Engineer/);
    await expect(
      page.locator(".job-card-title a", { hasText: "Senior Backend Engineer" }).first(),
    ).toBeVisible();
  } finally {
    await withDb((db) => db.execute(sql`delete from jobs where external_id = ${twin}`));
  }
});

test("an interview date counts down on the tracker and the job page", async ({ page }, info) => {
  await signIn(page, freshEmail(info), "/jobs?q=senior+backend");
  await openJobFromResults(page, "Senior Backend Engineer");
  const jobUrl = page.url();
  await page.getByRole("button", { name: "I applied: track Senior Backend Engineer" }).click();
  await expect(page.getByText(/You applied/)).toBeVisible();
  // The date field shows up once the application reaches Interviewing.
  await expect(page.getByLabel("Next interview for Senior Backend Engineer")).toHaveCount(0);
  await page
    .getByLabel("Application stage for Senior Backend Engineer")
    .selectOption("interviewing");
  await Promise.all([
    page.waitForResponse((r) => r.request().method() === "POST" && r.url().includes("/jobs/")),
    page.getByRole("button", { name: "Update" }).click(),
  ]);

  const day = (offset: number) =>
    new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles" }).format(
      new Date(Date.now() + offset * 86_400_000),
    );
  await page.goto("/saved?tab=applications");
  const field = page.getByLabel("Next interview for Senior Backend Engineer");
  await field.fill(day(3));
  await page.getByRole("button", { name: "Save date" }).click();
  await expect(
    page.getByText(/^Interview in 3 days \([A-Z][a-z]{2}, [A-Z][a-z]{2} \d{1,2}\)$/),
  ).toBeVisible();
  await expect(field).toHaveValue(day(3));
  expect(await audit(page)).toEqual([]);

  // The home page lists it under Upcoming interviews.
  await page.goto("/");
  const upcoming = page.getByRole("region", { name: "Upcoming interviews" });
  await expect(upcoming.getByText(/^Interview in 3 days/)).toBeVisible();
  await expect(upcoming.getByRole("link", { name: "Senior Backend Engineer" })).toBeVisible();
  expect(await audit(page)).toEqual([]);
  await upcoming.getByRole("link", { name: "All applications" }).click();
  await expect(page).toHaveURL(/\/saved\?tab=applications$/);

  await page.goto(jobUrl);
  await expect(page.getByText(/^Interview in 3 days/)).toBeVisible();
  await page
    .getByRole("button", { name: "Clear interview date for Senior Backend Engineer" })
    .click();
  await expect(page.getByText(/^Interview in/)).toHaveCount(0);
  await expect(page.getByLabel("Next interview for Senior Backend Engineer")).toHaveValue("");
  await page.goto("/");
  await expect(page.getByRole("region", { name: "Upcoming interviews" })).toHaveCount(0);
});

test("the Applications tab filters by stage and keeps the view after a change", async ({
  page,
}, info) => {
  await signIn(page, freshEmail(info), "/jobs?q=engineer");
  for (const title of ["Senior Backend Engineer", "Frontend Engineer"]) {
    await page.goto("/jobs?q=engineer");
    await openJobFromResults(page, title);
    await page.getByRole("button", { name: `I applied: track ${title}` }).click();
    await expect(page.getByText(/You applied/)).toBeVisible();
  }

  await page.goto("/saved?tab=applications");
  const filters = page.getByRole("navigation", { name: "Show applications" });
  await expect(filters.getByRole("link", { name: "All (2)" })).toHaveAttribute(
    "aria-current",
    "true",
  );
  const frontend = page.locator(".tracked-job").filter({ hasText: "Frontend Engineer" });
  await frontend.getByLabel("Application stage for Frontend Engineer").selectOption("rejected");
  await frontend.getByRole("button", { name: "Update" }).click();
  await expect(frontend.locator(".sw-badge").last()).toHaveText("Not selected");

  await filters.getByRole("link", { name: "Active (1)" }).click();
  await expect(page).toHaveURL(/\/saved\?tab=applications&show=active$/);
  await expect(page.locator(".tracked-job .job-card-title")).toHaveText([
    "Senior Backend Engineer",
  ]);
  expect(await audit(page)).toEqual([]);

  await filters.getByRole("link", { name: "Closed (1)" }).click();
  await expect(page.locator(".tracked-job .job-card-title")).toHaveText(["Frontend Engineer"]);
  // A change made in a filtered view comes back to the same view.
  await frontend.getByLabel("Application stage for Frontend Engineer").selectOption("applied");
  await frontend.getByRole("button", { name: "Update" }).click();
  await expect(page).toHaveURL(/show=closed/);
  await expect(page.getByText("No closed applications.")).toBeVisible();
  await page.getByRole("link", { name: "Show all" }).click();
  await expect(page.locator(".tracked-job")).toHaveCount(2);
});

test("Saved jobs can hide the ones that closed", async ({ page }, info) => {
  const email = freshEmail(info);
  await signIn(page, email, "/jobs?q=senior+backend");
  await openJobFromResults(page, "Senior Backend Engineer");
  const id = /\/jobs\/([0-9a-f-]{36})\//.exec(page.url())![1]!;
  const twin = `e2e-closed-open-${info.project.name}-${Date.now()}`;
  await withDb(async (db) => {
    await db.execute(sql`
      insert into jobs (company_id, source_id, external_id, title, normalized_title,
        description_html, description_text, apply_url, fingerprint, first_seen_at, closed_at)
      select company_id, source_id, ${twin}, 'Closed Twin Role', 'closed twin role', '', '',
        apply_url, ${twin}, now() - interval '30 days', now() - interval '1 day'
      from jobs where id = ${id}
    `);
    await db.execute(sql`
      insert into saved_jobs (user_id, job_id)
      select u.id, j.id from users u, jobs j
      where u.email = ${email} and (j.external_id = ${twin} or j.id = ${id})
    `);
  });
  try {
    await page.goto("/saved");
    const filters = page.getByRole("navigation", { name: "Show saved jobs" });
    await expect(filters.getByRole("link", { name: "All (2)" })).toHaveAttribute(
      "aria-current",
      "true",
    );
    await filters.getByRole("link", { name: "Still open (1)" }).click();
    await expect(page).toHaveURL(/\/saved\?show=open$/);
    await expect(page.locator(".saved-list .job-card-title")).toHaveText([
      "Senior Backend Engineer",
    ]);
    await expect(page.getByText("Closed jobs stay here for 30 days")).toBeHidden();
    expect(await audit(page)).toEqual([]);
    // Unsaving from the open view comes back to it, which is now empty.
    await page
      .locator(".saved-list .job-card")
      .getByRole("button", { name: "Saved: Senior Backend Engineer. Remove from saved" })
      .click();
    await expect(page).toHaveURL(/show=open/);
    await expect(page.getByText("All your saved jobs have closed.")).toBeVisible();
  } finally {
    await withDb((db) => db.execute(sql`delete from jobs where external_id = ${twin}`));
  }
});

test("two saved jobs can be compared side by side", async ({ page }, info) => {
  const email = freshEmail(info);
  await signIn(page, email, "/saved");
  await withDb(async (db) => {
    await db.execute(sql`
      insert into saved_jobs (user_id, job_id)
      select u.id, j.id from users u,
        (select id from jobs where closed_at is null order by title limit 2) j
      where u.email = ${email}
    `);
  });
  await page.goto("/saved");
  const picks = page.getByRole("checkbox", { name: /^Compare / });
  await expect(picks).toHaveCount(2);
  const titles = await page.locator(".saved-list .job-card-title").allTextContents();
  await picks.nth(0).check();
  await picks.nth(1).check();
  await page.getByRole("button", { name: "Compare selected" }).click();
  await expect(page).toHaveURL(/\/saved\/compare\?id=[0-9a-f-]{36}&id=[0-9a-f-]{36}$/);
  await expect(page.getByRole("heading", { name: "Compare saved jobs" })).toBeVisible();
  const table = page.getByRole("table");
  await expect(table.getByRole("columnheader")).toHaveText(titles.map((t) => t.trim()));
  for (const row of ["Company", "Pay", "Skills you have", "Skills to pick up"]) {
    await expect(table.getByRole("rowheader", { name: row, exact: true })).toBeVisible();
  }
  expect(await audit(page)).toEqual([]);

  // One job isn't a comparison.
  const first = new URL(page.url()).searchParams.get("id");
  await page.goto(`/saved/compare?id=${first}`);
  await expect(page.getByText("Pick two or three saved jobs")).toBeVisible();
});
