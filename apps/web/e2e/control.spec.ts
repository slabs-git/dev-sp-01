import { expect, test } from "@playwright/test";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { OUTBOX } from "../playwright.config";
import { audit, freshEmail, openRole, signIn, withDb } from "./helpers";

// The employer control panel against the demo data: Fernwood Labs' "Senior Backend Engineer" asks
// for Go, PostgreSQL and Kafka.

const unique = () => `${Date.now().toString(36)}${Math.floor(Math.random() * 1e6).toString(36)}`;

async function mailTo(email: string): Promise<{ subject: string; text: string }> {
  for (let i = 0; i < 40; i++) {
    for (const f of (await readdir(OUTBOX).catch(() => [] as string[])).sort().reverse()) {
      const m = JSON.parse(await readFile(join(OUTBOX, f), "utf8")) as {
        to: string;
        subject: string;
        text: string;
      };
      if (m.to === email && m.subject.includes("invited you")) return m;
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`no invite for ${email}`);
}

test("an employer finds an open-to-work candidate on a role's page and invites them", async ({
  page,
  browser,
}, info) => {
  // A candidate who is open to work, with skills the listing asks for and a private salary floor.
  const tag = unique();
  const headline = `Backend engineer ${tag} who keeps queues moving`;
  const candidate = await browser.newPage();
  const candidateEmail = freshEmail(info);
  await signIn(candidate, candidateEmail, "/profile");
  await candidate.getByLabel("Headline").fill(headline);
  await candidate.getByLabel("Salary floor (USD a year)").fill("123,457");
  await candidate.getByLabel(/^Open to work/).check();
  await candidate.getByRole("button", { name: "Save preferences" }).click();
  await expect(candidate.getByRole("status")).toHaveText("Preferences saved.");
  const form = candidate.locator("#add-block");
  await form.getByLabel("Role or project").fill("Platform Engineer");
  await form.getByLabel("Company or context").fill("Sage Payments");
  await form
    .getByLabel("Outcomes, one per line")
    .fill("Moved billing events to Kafka, 0 lost messages in a year");
  await form.getByLabel("Skills used").fill("Go, PostgreSQL, Kafka");
  await form.getByRole("button", { name: "Add milestone" }).click();
  await expect(candidate.getByRole("status")).toHaveText("Milestone added.");

  // The employer's dashboard leads with what needs them, then each role with its numbers.
  await signIn(page, `ctrl-${tag}@fernwood.example`, "/employers/claim");
  await page.getByRole("button", { name: "Claim Fernwood Labs" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Fernwood Labs");
  const row = page.locator(".roles-list .roles-row").filter({ hasText: "Senior Backend Engineer" });
  await expect(row).toBeVisible();
  expect(await audit(page)).toEqual([]);

  await openRole(page, "Senior Backend Engineer");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Senior Backend Engineer");
  await expect(page.getByRole("navigation", { name: "Breadcrumb" })).toContainText("Roles");
  await expect(page.locator(".control-grid")).toContainText("Apply rate");
  await expect(page.locator(".control-grid")).toContainText("Pay vs market");
  await expect(page.locator(".skill-chips")).toContainText("Kafka");
  await expect(page.locator(".health")).toContainText("Pay range listed");

  const card = page.locator(".cand").filter({ hasText: headline });
  await expect(card.locator(".cand-score")).toHaveText("100%skill match");
  await expect(card.locator(".cand-skills .has")).toHaveCount(3);
  // Skills and work only: no email, no salary floor, no photo.
  const html = await page.content();
  expect(html).not.toContain(candidateEmail);
  expect(html).not.toMatch(/123,?457/);
  await expect(card.locator("img")).toHaveCount(0);
  expect(await audit(page)).toEqual([]);

  await card.getByText("Invite to apply").click();
  await card
    .getByLabel("A short note (optional)")
    .fill("Your Kafka billing work is exactly what we need.");
  await card.getByRole("button", { name: /^Send invite/ }).click();
  await expect(page.getByRole("status").first()).toContainText("Invite sent.");
  await expect(page.locator(".cand").filter({ hasText: headline })).toContainText(
    "Invited to apply",
  );

  // The candidate gets an email from samepath and sees the invitation on their profile.
  const mail = await mailTo(candidateEmail);
  expect(mail.subject).toBe("Fernwood Labs invited you to apply: Senior Backend Engineer");
  expect(mail.text).toContain("Your Kafka billing work is exactly what we need.");
  await candidate.goto("/profile");
  const invites = candidate.getByRole("heading", { name: /Invitations/ }).locator("..");
  await expect(invites).toContainText("Senior Backend Engineer");
  await expect(invites).toContainText("Fernwood Labs");
  await candidate.close();
});

test("a role page belongs to its company", async ({ page }) => {
  await signIn(page, `other-${unique()}@ochre.example`, "/employers/claim");
  await page.getByRole("button", { name: "Claim Ochre Analytics" }).click();
  // Wait for the claim to land: before it does, the user has no company and every
  // employer page redirects to /employers/claim (a 200 once followed).
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Ochre Analytics");
  const fernwoodJob = await withDb(async (db) => {
    const { sql } = await import("drizzle-orm");
    const rows = await db.execute<{ id: string }>(
      sql`select j.id from jobs j join companies c on c.id = j.company_id where c.domain = 'fernwood.example' limit 1`,
    );
    return rows[0]?.id ?? "";
  });
  // Another company's role, and a role that doesn't exist, are both 404s.
  // maxRedirects 0: a redirect must never pass as the page.
  const status = async (url: string) => (await page.request.get(url, { maxRedirects: 0 })).status();
  expect(fernwoodJob).not.toBe("");
  expect(await status(`/employers/jobs/${fernwoodJob}`)).toBe(404);
  expect(await status("/employers/jobs/00000000-0000-0000-0000-000000000000")).toBe(404);
});
