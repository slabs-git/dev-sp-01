import { expect, test, type Browser, type Page, type TestInfo } from "@playwright/test";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { OUTBOX } from "../playwright.config";
import { audit, freshEmail, signIn, withDb } from "./helpers";

// Recruiter tools against the demo data: Fernwood Labs' "Senior Backend Engineer" asks for Go,
// PostgreSQL and Kafka.

const unique = () => `${Date.now().toString(36)}${Math.floor(Math.random() * 1e6).toString(36)}`;
const ROLE = "Senior Backend Engineer";

async function mailTo(email: string, subject: RegExp): Promise<{ subject: string; text: string }> {
  for (let i = 0; i < 40; i++) {
    for (const f of (await readdir(OUTBOX).catch(() => [] as string[])).sort().reverse()) {
      const m = JSON.parse(await readFile(join(OUTBOX, f), "utf8")) as {
        to: string;
        subject: string;
        text: string;
      };
      if (m.to === email && subject.test(m.subject)) return m;
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`no email to ${email} matching ${String(subject)}`);
}

/** A second person's browser: its own context (axe needs one), shaped like this project's device. */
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

/** A signed-in candidate who is open to work with the skills the role asks for. */
async function openCandidate(browser: Browser, info: TestInfo, headline: string) {
  const page = await another(browser, info);
  const email = freshEmail(info);
  await signIn(page, email, "/profile");
  await page.getByLabel("Headline").fill(headline);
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

/** Sign in with a Fernwood address, claim the company and open the role's page. */
async function recruiterOnRole(page: Page, email: string) {
  await signIn(page, email, "/employers/claim");
  await page.getByRole("button", { name: "Claim Fernwood Labs" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Fernwood Labs");
  await page
    .locator(".roles .role")
    .filter({ hasText: ROLE })
    .getByRole("link", { name: ROLE, exact: true })
    .click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(ROLE);
}

test("a recruiter shortlists a candidate, moves them along, and a hiring manager weighs in", async ({
  page,
  browser,
}, info) => {
  const tag = unique();
  const headline = `Backend engineer ${tag} who keeps queues moving`;
  const candidate = await openCandidate(browser, info, headline);
  await candidate.page.close();

  await recruiterOnRole(page, `rec-${tag}@fernwood.example`);
  const match = page.locator(".cand").filter({ hasText: headline });
  await match.getByRole("button", { name: /^Shortlist/ }).click();
  await expect(page.getByRole("status").first()).toContainText("Added to your shortlist.");
  await expect(page.locator(".cand").filter({ hasText: headline })).toContainText(
    "In pipeline: Shortlisted",
  );

  // The pipeline: a column per stage, the candidate in the first.
  await page.getByRole("navigation", { name: "Views of this role" }).getByText("Pipeline").click();
  await expect(page).toHaveURL(/\/pipeline/);
  const column = (name: string) => page.locator(".pipe-col").filter({ hasText: name });
  const cardIn = (name: string) => column(name).locator(".pipe-card").filter({ hasText: headline });
  await expect(cardIn("Shortlisted")).toBeVisible();
  await expect(page.locator(".pipe-col")).toHaveCount(8);
  expect(await audit(page)).toEqual([]);

  await cardIn("Shortlisted").getByRole("combobox").selectOption("interviewing");
  await cardIn("Shortlisted").getByRole("button", { name: /^Move/ }).click();
  await expect(page.getByRole("status").first()).toHaveText("Moved to Interviewing.");
  await expect(cardIn("Interviewing")).toBeVisible();

  // The candidate's page: skills against the listing, and the team's private notes and votes.
  await cardIn("Interviewing").locator(".pipe-card-name").click();
  await expect(page.getByRole("navigation", { name: "Breadcrumb" })).toContainText(ROLE);
  await expect(page.locator(".cand-profile .cand-skills .has")).toHaveCount(3);
  await page.getByLabel("Add a note for your team").fill("Strong on Kafka. Worth a call.");
  await page.getByRole("button", { name: "Save note" }).click();
  await expect(page.getByRole("status").first()).toContainText("Note saved.");
  await expect(page.locator(".notes")).toContainText("Strong on Kafka. Worth a call.");
  await page.getByRole("button", { name: /^Yes/ }).click();
  await expect(page.getByRole("button", { name: /^Yes/ })).toHaveAttribute("aria-pressed", "true");
  const html = await page.content();
  expect(html).not.toContain(candidate.email);
  expect(await audit(page)).toEqual([]);
  const candidateUrl = page.url();

  // Invite a hiring manager to this role. Addresses outside the company are refused.
  await page.goto(new URL(page.url()).pathname.replace(/\/candidates\/.*/, ""));
  await page.getByRole("link", { name: "Add a hiring manager" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Hiring team");
  await expect(page.getByRole("checkbox", { name: ROLE })).toBeChecked();
  await page.getByLabel("Work email").fill(`hm-${tag}@gmail.com`);
  await page.getByRole("button", { name: "Send invitation" }).click();
  await expect(page.getByText("Teammates need an address at")).toBeVisible();
  const managerEmail = `hm-${tag}@fernwood.example`;
  await page.getByLabel("Work email").fill(managerEmail);
  await page.getByRole("button", { name: "Send invitation" }).click();
  await expect(page.getByRole("status").first()).toContainText(
    `Invitation sent to ${managerEmail}`,
  );
  await expect(page.locator(".team-row").filter({ hasText: managerEmail })).toContainText(
    "Hiring manager",
  );
  expect(await audit(page)).toEqual([]);

  // The hiring manager follows the emailed link, signs in and accepts.
  const invite = await mailTo(managerEmail, /review candidates/);
  expect(invite.subject).toContain(ROLE);
  const joinPath = new URL(invite.text.match(/https?:\/\/\S+\/employers\/join\/\S+/)![0]).pathname;
  const manager = await another(browser, info);
  await manager.goto(joinPath);
  await expect(manager.getByRole("heading", { level: 1 })).toHaveText(
    "Join Fernwood Labs on samepath",
  );
  expect(await audit(manager)).toEqual([]);
  await signIn(manager, managerEmail, joinPath);
  await manager.getByRole("button", { name: "Accept and join" }).click();
  await expect(manager).toHaveURL(/\/pipeline/);
  await expect(manager.locator(".control-meta")).toContainText("You’re reviewing this role");

  // They see the shortlist and can vote and comment, but not move, invite or post.
  const theirCard = manager.locator(".pipe-card").filter({ hasText: headline });
  await expect(theirCard).toBeVisible();
  await expect(theirCard.getByRole("button", { name: /^Move/ })).toHaveCount(0);
  await theirCard.locator(".pipe-card-name").click();
  await expect(manager.locator(".notes")).toContainText("Strong on Kafka. Worth a call.");
  await manager.getByRole("button", { name: /^No/ }).click();
  await expect(manager.getByRole("button", { name: /^No/ })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await manager.getByLabel("Add a note for your team").fill("Not enough on-call experience.");
  await manager.getByRole("button", { name: "Save note" }).click();
  await expect(manager.locator(".notes")).toContainText("Not enough on-call experience.");
  await expect(manager.getByRole("button", { name: "Move", exact: true })).toHaveCount(0);

  await manager.goto("/employers/dashboard");
  await expect(manager.locator(".dashboard-head")).toContainText("Roles you’re reviewing");
  await expect(manager.locator(".roles .role")).toHaveCount(1);
  await expect(manager.getByRole("link", { name: "Post a job" })).toHaveCount(0);
  await manager.goto("/employers/post");
  await expect(manager).toHaveURL(/\/employers\/dashboard/);
  await manager.goto("/employers/team");
  await expect(manager).toHaveURL(/\/employers\/dashboard/);
  const otherRole = await withDb(async (db) => {
    const { sql } = await import("drizzle-orm");
    const rows = await db.execute<{ id: string }>(
      sql`select j.id from jobs j join companies c on c.id = j.company_id where c.domain = 'fernwood.example' and j.title <> ${ROLE} limit 1`,
    );
    return rows[0]?.id ?? "";
  });
  expect((await manager.request.get(`/employers/jobs/${otherRole}`)).status()).toBe(404);
  await manager.close();

  // The recruiter hears about the feedback and sees both votes.
  await page.goto("/notifications");
  await expect(
    page.locator(".notif").filter({ hasText: /thumbs down|left a note/ }),
  ).not.toHaveCount(0);
  await page.goto(candidateUrl);
  await expect(page.getByRole("button", { name: /^Yes/ })).toContainText("1");
  await expect(page.getByRole("button", { name: /^No/ })).toContainText("1");
});

test("a candidate says they’re interested and talks to the employer without sharing an email", async ({
  page,
  browser,
}, info) => {
  const tag = unique();
  const headline = `Streaming engineer ${tag} with a taste for small teams`;
  const { page: candidate, email: candidateEmail } = await openCandidate(browser, info, headline);
  const recruiterEmail = `talk-${tag}@fernwood.example`;

  await recruiterOnRole(page, recruiterEmail);
  const match = page.locator(".cand").filter({ hasText: headline });
  await match.getByText("Invite to apply").click();
  await match.getByLabel("A short note (optional)").fill("Your Kafka work stood out.");
  await match.getByRole("button", { name: /^Send invite/ }).click();
  await expect(page.getByRole("status").first()).toContainText("Invite sent.");

  // The invitation page: one clear choice, and nothing can be sent to them until they make it.
  await candidate.goto("/notifications");
  await candidate.locator(".notif.is-unread").getByRole("link").click();
  await expect(candidate).toHaveURL(/\/invitations\//);
  await expect(candidate.getByRole("heading", { level: 1 })).toHaveText(
    "Fernwood Labs invited you to apply",
  );
  await expect(candidate.locator(".thread-note")).toContainText("Your Kafka work stood out.");
  expect(await audit(candidate)).toEqual([]);
  await candidate
    .getByLabel("A message to go with it (optional)")
    .fill("Happy to talk. How big is the team?");
  await candidate.getByRole("button", { name: "I’m interested" }).click();
  await expect(candidate.getByRole("status").first()).toContainText("They know you’re interested.");
  await expect(candidate.locator(".thread .msg")).toHaveCount(1);

  // The recruiter is told, by notification and email, and the dashboard says who's waiting.
  const told = await mailTo(recruiterEmail, /sent you a message about/);
  expect(told.text).toContain("How big is the team?");
  expect(told.text).not.toContain(candidateEmail);
  await page.goto("/employers/dashboard");
  await expect(page.locator(".attention")).toContainText("waiting on a reply");
  await page.goto("/notifications");
  await page
    .locator(".notif")
    .filter({ hasText: "is interested" })
    .first()
    .getByRole("link")
    .click();
  await expect(page).toHaveURL(/\/candidates\//);
  await expect(page.locator(".thread .msg")).toContainText("How big is the team?");
  expect(await page.content()).not.toContain(candidateEmail);
  await page.getByLabel(/^Write to/).fill("Six engineers. Does Thursday work for a call?");
  await page.getByRole("button", { name: "Send message" }).click();
  await expect(page.getByRole("status").first()).toHaveText("Message sent.");
  await expect(page.locator(".thread .msg")).toHaveCount(2);
  expect(await audit(page)).toEqual([]);

  // The candidate gets it by email and on samepath, and replies.
  const reply = await mailTo(candidateEmail, /sent you a message about/);
  expect(reply.subject).toBe(`Fernwood Labs sent you a message about ${ROLE}`);
  expect(reply.text).toContain("Does Thursday work for a call?");
  await candidate.reload();
  await expect(candidate.locator(".thread .msg")).toHaveCount(2);
  await candidate.getByLabel("Your message").fill("Thursday works.");
  await candidate.getByRole("button", { name: "Send message" }).click();
  await expect(candidate.locator(".thread .msg")).toHaveCount(3);
  expect(await audit(candidate)).toEqual([]);

  // In the pipeline they're flagged as waiting on the recruiter.
  await page.getByRole("navigation", { name: "Views of this role" }).getByText("Pipeline").click();
  await expect(page.locator(".pipe-card").filter({ hasText: headline })).toContainText(
    "Replied, waiting on you",
  );

  // Ending the conversation closes it for both sides.
  await candidate.getByRole("button", { name: "End the conversation" }).click();
  await expect(candidate.getByRole("status").first()).toContainText("not interested");
  await page.reload();
  const passed = page.locator(".pipe-col").filter({ hasText: "Passed" });
  await expect(passed.locator(".pipe-card").filter({ hasText: headline })).toBeVisible();
  await passed
    .locator(".pipe-card")
    .filter({ hasText: headline })
    .locator(".pipe-card-name")
    .click();
  await expect(page.locator("#conversation")).toContainText("The conversation is closed.");
  await expect(page.getByRole("button", { name: "Send message" })).toHaveCount(0);
  await candidate.close();
});

test("a role’s team is told about new strong matches once", async ({ page, browser }, info) => {
  const tag = unique();
  // The recruiter joins first, so whichever run surfaces the candidate also tells them.
  await recruiterOnRole(page, `alert-${tag}@fernwood.example`);
  const headline = `Kafka engineer ${tag} newly open to work`;
  const candidate = await openCandidate(browser, info, headline);
  await candidate.page.close();

  await withDb(async (db) => {
    const { notifyNewCandidates } = await import("@samepath/employers");
    await notifyNewCandidates(db);
  });
  await page.goto("/notifications");
  const note = page
    .locator(".notif")
    .filter({ hasText: new RegExp(`new strong match(es)? for ${ROLE}`) })
    .first();
  await expect(note).toBeVisible();
  await note.getByRole("link").click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(ROLE);
  await expect(
    page.locator(".cand").filter({ hasText: headline }).locator(".cand-name"),
  ).toContainText("New");
  // The hiring-team notification types appear in settings for people on a hiring team.
  await page.goto("/notifications#settings");
  await expect(page.getByLabel("New candidates matching your roles")).toBeChecked();
});

test("an invitation link only works for the invited, signed-in address", async ({ page }) => {
  await page.goto("/employers/join/not-a-real-token-000000000000");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("This invitation isn’t valid");
  await page.goto("/invitations/00000000-0000-4000-8000-000000000000");
  await expect(page).toHaveURL(/\/signin/);
});

test("a recruiter drags a candidate to another stage", async ({ page, browser }, info) => {
  test.skip(
    !!info.project.use.isMobile,
    "Browsers don't support drag and drop with touch; phones use the menu.",
  );
  const tag = unique();
  const headline = `Drag-and-drop engineer ${tag}`;
  const candidate = await openCandidate(browser, info, headline);
  await candidate.page.close();

  await recruiterOnRole(page, `drag-${tag}@fernwood.example`);
  await page
    .locator(".cand")
    .filter({ hasText: headline })
    .getByRole("button", { name: /^Shortlist/ })
    .click();
  await expect(page.getByRole("status").first()).toContainText("Added to your shortlist.");
  await page.getByRole("navigation", { name: "Views of this role" }).getByText("Pipeline").click();
  await page.waitForURL(/\/pipeline/);
  await page.waitForLoadState("networkidle");

  const card = page
    .locator(".pipe-col")
    .filter({ hasText: "Shortlisted" })
    .locator(".pipe-card")
    .filter({ hasText: headline });
  await expect(card).toHaveAttribute("draggable", "true");
  // A nearby column: the board scrolls sideways, and drag and drop needs both ends on screen.
  // Both ends of a drag must be on screen: start with the top of the board in view.
  await page
    .locator(".pipe")
    .evaluate((el) => window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - 100));
  await card.dragTo(page.locator(".pipe-col[data-stage='applied']"));
  await expect(page.getByRole("status").first()).toHaveText("Moved to Applied.");
  await expect(
    page.locator(".pipe-col[data-stage='applied'] .pipe-card").filter({ hasText: headline }),
  ).toBeVisible();
  // Dropping on the column it's already in does nothing.
  const moved = page
    .locator(".pipe-col[data-stage='applied'] .pipe-card")
    .filter({ hasText: headline });
  await moved.dragTo(page.locator(".pipe-col[data-stage='applied']"));
  await expect(page).not.toHaveURL(/done=moved.*done=moved/);
  expect(await audit(page)).toEqual([]);
});
