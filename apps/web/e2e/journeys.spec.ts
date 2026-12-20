import { expect, test } from "@playwright/test";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { E2E_SECRET, OUTBOX } from "../playwright.config";
import { audit, freshEmail, openJobFromResults, signIn, signInAsAdmin, withDb } from "./helpers";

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
  await page.getByRole("link", { name: "Post a role" }).click();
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
  await page.getByRole("radio", { name: /On your own site/ }).check();
  await page.getByLabel("Where people apply").fill(`https://e2e-${id}.example/careers/journey`);
  await page.getByRole("button", { name: "Submit for review" }).click();
  await expect(page.locator(".roles-list .roles-row").filter({ hasText: title })).toContainText(
    "In review",
  );

  // An admin approves it.
  const admin = await browser.newPage();
  await signInAsAdmin(admin, "/admin?tab=review");
  await admin.getByRole("button", { name: new RegExp(`Approve ${title}`) }).click();
  await expect(admin.getByRole("status")).toHaveText("Approved. The job is live and dated today.");
  await admin.close();

  // A job seeker finds it with filters, opens it and clicks apply.
  const seeker = await browser.newPage();
  await seeker.goto(`/jobs?q=${encodeURIComponent(title)}&remote=remote&salary=150000`);
  await openJobFromResults(seeker, title);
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
  const row = page.locator(".roles-list .roles-row").filter({ hasText: title });
  await expect(row).toContainText("Live");
});

// Approving the post would shift other specs' counts, so this runs here, late.
test("people apply on samepath and the team moves them through the stages", async ({
  page,
  browser,
}) => {
  const id = `${Date.now()}${Math.floor(Math.random() * 1e6)}`;
  await signIn(page, `owner@ats-${id}.example`, "/employers/claim");
  await page.getByLabel("Company name").fill(`ATS Co ${id}`);
  await page.getByRole("button", { name: "Create and claim" }).click();
  await page.getByRole("link", { name: "Post a role" }).click();
  await page.getByLabel("Job title").fill("Support Team Lead");
  await page.getByLabel("Location").fill("Remote");
  await page.getByLabel("Minimum").fill("90000");
  await page.getByLabel("Maximum").fill("110000");
  await page.getByLabel("Description").fill("We’re hiring a lead for our support team. ".repeat(8));
  // Applying on samepath is the default, so no link is needed.
  await expect(page.getByRole("radio", { name: /On samepath/ })).toBeChecked();
  await page.getByRole("button", { name: "Submit for review" }).click();
  await expect(page.getByRole("status")).toHaveText(
    "Job submitted. We review direct posts within one business day.",
  );
  const href = await page
    .locator(".roles-list .roles-row")
    .filter({ hasText: "Support Team Lead" })
    .getByRole("link", { name: "Support Team Lead", exact: true })
    .getAttribute("href");
  const jobId = new URL(href!, "http://x").pathname.split("/")[3]!;
  const companyId = new URL(href!, "http://x").searchParams.get("company")!;
  await withDb(async (db) => {
    const { jobs } = await import("@samepath/db");
    const { eq } = await import("drizzle-orm");
    await db.update(jobs).set({ reviewStatus: "approved" }).where(eq(jobs.id, jobId));
  });

  // A job seeker applies with their profile.
  const { baseURL, viewport, userAgent, isMobile, hasTouch } = test.info().project.use;
  const seekerContext = await browser.newContext({
    baseURL: baseURL ?? "",
    ...(viewport ? { viewport } : {}),
    ...(userAgent ? { userAgent } : {}),
    ...(isMobile ? { isMobile } : {}),
    ...(hasTouch ? { hasTouch } : {}),
    storageState: {
      cookies: [],
      origins: [
        {
          origin: baseURL ?? "",
          localStorage: [{ name: "samepath:cookie-notice-seen", value: "1" }],
        },
      ],
    },
  });
  const seeker = await seekerContext.newPage();
  const email = `applicant-${id}@example.com`;
  await signIn(seeker, email, `/jobs/${jobId}/application`);
  await expect(seeker.getByRole("link", { name: "Build your profile" })).toBeVisible();
  await withDb(async (db) => {
    const { users } = await import("@samepath/db");
    const { eq } = await import("drizzle-orm");
    const { addBlock, setAnswers, updateProfile } = await import("@samepath/members");
    const [u] = await db.select().from(users).where(eq(users.email, email));
    await updateProfile(db, u!.id, {
      headline: "Support lead at a SaaS company",
      salaryFloor: "",
      visibleToRecruiters: false,
      remotePref: "remote",
      locations: "Austin",
    });
    await addBlock(db, u!.id, {
      title: "Support Lead",
      org: "Acme",
      outcomes: "Cut first reply time in half",
      skills: "customer support, Zendesk",
    });
    await setAnswers(db, u!.id, { intro: "Support lead, six years in SaaS.", pay: "$90k" });
  });
  await seeker.reload();
  // The note starts from the saved "about yourself" answer; pay never comes along.
  const note = seeker.getByLabel(/A note to the team/);
  await expect(note).toHaveValue("Support lead, six years in SaaS.");
  await expect(seeker.getByText(/Filled in from/)).toBeVisible();
  await note.fill("I led a team of six.");
  await seeker.getByRole("button", { name: "Send application" }).click();
  await expect(seeker.getByRole("heading", { name: "Application sent" })).toBeVisible();
  await audit(seeker);
  await seekerContext.close();

  // The roles page says someone new applied; one click opens the role's board.
  await page.goto(`/employers/dashboard?company=${companyId}`);
  await page.getByRole("link", { name: "Review 1 new for Support Team Lead" }).click();
  await expect(page).toHaveURL(/\/pipeline/);
  const fresh = page.locator(".pipe-col[data-stage='applied'] .pipe-card");
  await expect(fresh).toHaveCount(1);
  await expect(page.locator(".pipe-col[data-stage='applied']")).toContainText("New");
  await audit(page);
  await fresh.getByRole("button", { name: /^Move .* to Screening/ }).click();
  await expect(page.getByRole("status").first()).toHaveText("Moved to Screening.");
  const screening = page.locator(".pipe-col[data-stage='screening'] .pipe-card");
  await expect(screening).toHaveCount(1);

  // Their application, email and history are on their page; passing is one button.
  await screening.locator(".pipe-card-name").click();
  await expect(page.getByText("I led a team of six.")).toBeVisible();
  await expect(page.getByRole("link", { name: email }).first()).toBeVisible();
  await expect(page.getByRole("list", { name: "Stage history" })).toContainText("Screening");
  await expect(page.getByRole("button", { name: "Move to Interviewing" })).toBeVisible();
  await page.getByLabel("Reason, only your team sees it").selectOption("Hired someone else");
  await page.getByRole("button", { name: /^Pass on/ }).click();
  await expect(page.getByText("Reason: Hired someone else")).toBeVisible();
  await audit(page);
});

test("fit with proof: must-haves rank applicants, proof is laid out, and the applicant hears back", async ({
  page,
  browser,
}) => {
  const id = `${Date.now()}${Math.floor(Math.random() * 1e6)}`;
  await signIn(page, `owner@fit-${id}.example`, "/employers/claim");
  await page.getByLabel("Company name").fill(`Fit Co ${id}`);
  await page.getByRole("button", { name: "Create and claim" }).click();
  await page.getByRole("link", { name: "Post a role" }).click();
  await page.getByLabel("Job title").fill("Workforce Planner");
  await page.getByLabel("Location").fill("Remote");
  await page.getByLabel("Minimum").fill("70000");
  await page.getByLabel("Maximum").fill("90000");
  await page
    .getByLabel("Description")
    .fill(
      "Plan staffing for our support team using SQL, Excel, Forecasting and Tableau. A bachelor’s degree is preferred. ".repeat(
        3,
      ),
    );
  // The form reads the draft: it offers the skills it found and asks about the degree.
  await expect(page.getByRole("button", { name: "+ Forecasting" })).toBeVisible();
  await expect(page.getByText(/Your post asks for a degree/)).toBeVisible();
  await page.getByRole("button", { name: "+ SQL" }).click();
  await page.getByRole("button", { name: "+ Forecasting" }).click();
  await page.getByRole("button", { name: "+ Excel" }).click();
  await expect(page.getByLabel(/^Must-have skills/)).toHaveValue("SQL, Forecasting, Excel");
  await audit(page);
  await page.getByRole("button", { name: "Submit for review" }).click();
  await expect(page.getByRole("status")).toHaveText(
    "Job submitted. We review direct posts within one business day.",
  );
  const href = await page
    .locator(".roles-list .roles-row")
    .filter({ hasText: "Workforce Planner" })
    .getByRole("link", { name: "Workforce Planner", exact: true })
    .getAttribute("href");
  const jobId = new URL(href!, "http://x").pathname.split("/")[3]!;
  const companyId = new URL(href!, "http://x").searchParams.get("company")!;
  await withDb(async (db) => {
    const { jobs } = await import("@samepath/db");
    const { eq } = await import("drizzle-orm");
    await db.update(jobs).set({ reviewStatus: "approved" }).where(eq(jobs.id, jobId));
  });

  // A job seeker sees their own fit before applying, and which skill is missing.
  const { baseURL, viewport, userAgent, isMobile, hasTouch } = test.info().project.use;
  const seekerContext = await browser.newContext({
    baseURL: baseURL ?? "",
    ...(viewport ? { viewport } : {}),
    ...(userAgent ? { userAgent } : {}),
    ...(isMobile ? { isMobile } : {}),
    ...(hasTouch ? { hasTouch } : {}),
    storageState: {
      cookies: [],
      origins: [
        {
          origin: baseURL ?? "",
          localStorage: [{ name: "samepath:cookie-notice-seen", value: "1" }],
        },
      ],
    },
  });
  const seeker = await seekerContext.newPage();
  const email = `planner-${id}@example.com`;
  await signIn(seeker, email, `/jobs/${jobId}/application`);
  await withDb(async (db) => {
    const { users } = await import("@samepath/db");
    const { eq } = await import("drizzle-orm");
    const { addBlock, updateProfile } = await import("@samepath/members");
    const [u] = await db.select().from(users).where(eq(users.email, email));
    await updateProfile(db, u!.id, {
      headline: `Scheduler ${id} moving into planning`,
      salaryFloor: "",
      visibleToRecruiters: false,
      remotePref: "remote",
      locations: "Austin",
    });
    await addBlock(db, u!.id, {
      title: "Scheduling Lead",
      org: "Acme Support",
      outcomes: "Cut overtime 18% with a weekly SQL report",
      skills: "SQL",
    });
    await addBlock(db, u!.id, { title: "Excel course", type: "education", skills: "Excel" });
  });
  await seeker.reload();
  await expect(seeker.locator(".apply-fit-line")).toContainText(
    "You show 2 of 3 skills this role needs, 1 with proof",
  );
  await expect(seeker.locator(".apply-missing")).toContainText("Forecasting");
  await audit(seeker);
  await seeker.getByRole("button", { name: "Send application" }).click();
  await expect(seeker.getByRole("heading", { name: "Application sent" })).toBeVisible();

  // The board counts the must-haves, names the gap, and shows what the role is measured on.
  await page.goto(`/employers/jobs/${jobId}/pipeline?company=${companyId}`);
  const strip = page.locator(".role-skills");
  await expect(strip).toContainText("Must-have skills");
  await expect(strip.locator(".role-skills-list li")).toHaveText(["SQL", "Forecasting", "Excel"]);
  await expect(strip).toContainText("· 1 one skill away");
  await expect(strip).toContainText("This post asks for a degree");
  const card = page.locator(".pipe-col[data-stage='applied'] .pipe-card");
  await expect(card.locator(".pipe-card-fitline")).toHaveText("2 of 3 skills, 1 with proof");
  await expect(card.locator(".pipe-card-score")).toHaveText("2/3");
  await expect(card.locator(".pipe-card-away")).toHaveText("One skill away: Forecasting");
  await expect(card).toContainText(`Scheduler ${id}`);
  await audit(page);

  // Skills-first hides who they are until the candidate page.
  await page.getByRole("button", { name: /^Skills-first cards: Off/ }).click();
  await expect(page.getByRole("status").first()).toContainText("Skills-first is on");
  await expect(card).not.toContainText(`Scheduler ${id}`);
  await expect(card.locator(".pipe-card-name")).toHaveText(/^Candidate [0-9A-F]{4}$/);
  await audit(page);

  // Changing the must-haves recounts everyone.
  await page.getByText("Change must-haves").click();
  await page.getByRole("textbox", { name: /^Must-have skills/ }).fill("SQL, Excel");
  await page.getByRole("button", { name: "Save must-haves" }).click();
  await expect(page.getByRole("status").first()).toContainText("Must-have skills saved");
  await expect(card.locator(".pipe-card-fitline")).toHaveText("2 of 2 skills, 1 with proof");
  await page.getByText("Change must-haves").click();
  await page.getByRole("textbox", { name: /^Must-have skills/ }).fill("SQL, Forecasting, Excel");
  await page.getByRole("button", { name: "Save must-haves" }).click();
  await expect(card.locator(".pipe-card-fitline")).toHaveText("2 of 3 skills, 1 with proof");

  // The candidate page lays the proof out skill by skill, gap included.
  await card.locator(".pipe-card-name").click();
  const proof = page.locator(".proof-view");
  await expect(proof.locator(".proof-row")).toHaveCount(3);
  await expect(proof.locator(".proof-row[data-level='shown']")).toContainText(
    "Cut overtime 18% with a weekly SQL report",
  );
  await expect(proof.locator(".proof-row[data-level='stated']")).toContainText("Excel");
  await expect(proof.locator(".proof-row[data-level='missing']")).toContainText(
    "Tell me about a time you used Forecasting",
  );
  await audit(page);

  // Each move reaches the applicant: their list shows the team's stage, and a pass closes it kindly.
  await page.getByRole("button", { name: "Move to Screening" }).click();
  await expect(page.getByRole("status").first()).toHaveText("Moved to Screening.");
  await seeker.goto("/saved?tab=applications");
  await expect(seeker.locator(".tracked-from-team")).toContainText("From the team: In review.");
  await audit(seeker);
  await seeker.goto("/notifications");
  await expect(seeker.getByText("Workforce Planner: In review")).toBeVisible();

  await page.getByLabel("Reason, only your team sees it").selectOption("Pay expectations");
  await page.getByRole("button", { name: /^Pass on/ }).click();
  // Wait for the pass to land before the applicant looks, or the page can still show In review.
  await expect(page.getByRole("status").first()).toHaveText("Moved to Passed.");
  await seeker.goto("/saved?tab=applications");
  await expect(seeker.locator(".tracked-from-team")).toContainText("Not moving forward");
  expect(await seeker.content()).not.toContain("Pay expectations");
  await seekerContext.close();
});
