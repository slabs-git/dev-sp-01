import { expect, test, type Browser, type Page } from "@playwright/test";
import { audit, freshEmail, signIn, signInAsAdmin, withDb } from "./helpers";

const unique = () => `${Date.now()}${Math.floor(Math.random() * 1e6)}`;
const DESCRIPTION = Array.from(
  { length: 4 },
  () => "You’ll design and ship planning tools with a small team that values clear writing.",
).join("\n\n");

/** An employer on a fresh domain submits a post; returns their page and the post's title. */
async function submitPost(
  browser: Browser,
  title: string,
): Promise<{ employer: Page; company: string }> {
  const employer = await browser.newPage();
  const id = unique();
  await signIn(employer, `owner@e2e-${id}.example`, "/employers/claim");
  await employer.getByLabel("Company name").fill(`Admin Test ${id}`);
  await employer.getByRole("button", { name: "Create and claim" }).click();
  await employer.getByRole("link", { name: "Post a job" }).click();
  await employer.getByLabel("Job title").fill(title);
  await employer.getByLabel("Location").fill("Remote (US)");
  await employer.getByLabel("Minimum").fill("120000");
  await employer.getByLabel("Maximum").fill("150000");
  await employer.getByLabel("Description").fill(DESCRIPTION);
  await employer.getByRole("radio", { name: /On your own site/ }).check();
  await employer.getByLabel("Where people apply").fill("https://e2e.example/apply");
  await employer.getByRole("button", { name: "Submit for review" }).click();
  await expect(employer.getByRole("status")).toContainText("Job submitted");
  return { employer, company: `Admin Test ${id}` };
}

test("the console is a 404 for everyone but admins", async ({ page }, info) => {
  expect((await page.goto("/admin"))?.status()).toBe(404);
  await signIn(page, freshEmail(info));
  expect((await page.goto("/admin"))?.status()).toBe(404);
  await expect(page.getByRole("link", { name: "Admin console" })).toHaveCount(0);
});

test("approving a direct post lists it in search, dated today", async ({ page, browser }) => {
  const title = `Planning Designer ${unique()}`;
  const { employer, company } = await submitPost(browser, title);
  await signInAsAdmin(page, "/admin?tab=review");
  await expect(page.getByRole("link", { name: "Review queue" })).toContainText("(");
  await page.getByRole("button", { name: `Approve ${title} at ${company}` }).click();
  await expect(page.getByRole("status")).toHaveText("Approved. The job is live and dated today.");

  await page.goto(`/jobs?q=${encodeURIComponent(title)}`);
  const card = page.locator(".job-card").filter({ hasText: title });
  await expect(card).toContainText(company);
  await expect(card).toContainText("Posted today");
  await employer.goto("/employers/dashboard");
  await expect(employer.locator(".roles .role").filter({ hasText: title })).toContainText("Live");
  await employer.close();
});

test("rejecting needs a note, and the employer sees it", async ({ page, browser }) => {
  const title = `Rejected Role ${unique()}`;
  const { employer, company } = await submitPost(browser, title);
  await signInAsAdmin(page, "/admin?tab=review");
  const item = page.locator(".admin-item").filter({ hasText: title });
  await item
    .getByLabel(`Note to the employer about ${title}`)
    .fill("The salary doesn’t match your careers page");
  await item.getByRole("button", { name: `Reject ${title} at ${company}` }).click();
  await expect(page.getByRole("status")).toHaveText(
    "Rejected. The employer sees your note on their dashboard.",
  );
  await employer.goto("/employers/dashboard");
  const row = employer.locator(".roles .role").filter({ hasText: title });
  await expect(row).toContainText("Not approved");
  // The dashboard flags it in "Needs you" as well.
  await expect(employer.locator(".attention")).toContainText("wasn’t approved");
  await expect(row).toContainText("Reviewer: The salary doesn’t match your careers page");
  await employer.close();
});

test("a reported listing can be removed, and restored", async ({ page, browser }) => {
  const title = `Reported Role ${unique()}`;
  const { employer } = await submitPost(browser, title);
  await employer.close();
  const jobId = await withDb(async (db) => {
    const { approvePost, fileReport } = await import("@samepath/admin");
    const { jobs } = await import("@samepath/db");
    const { eq } = await import("drizzle-orm");
    const [job] = await db.select({ id: jobs.id }).from(jobs).where(eq(jobs.title, title));
    await approvePost(db, job!.id);
    await fileReport(db, job!.id, { reason: "scam", details: "Asks for a deposit to apply" });
    return job!.id;
  });
  await signInAsAdmin(page, "/admin?tab=reports");
  const item = page.locator(".admin-item").filter({ hasText: title });
  await expect(item).toContainText("Scam or fake");
  await expect(item).toContainText("Asks for a deposit to apply");
  await item.getByRole("button", { name: `Remove listing: ${title}` }).click();
  await expect(page.getByRole("status")).toHaveText("Listing removed.");
  expect((await page.request.get(`/jobs/${jobId}`, { maxRedirects: 0 })).status()).toBe(404);

  await page.goto("/admin?tab=removed");
  await page.getByRole("button", { name: `Restore ${title}` }).click();
  await expect(page.getByRole("status")).toHaveText("Listing restored.");
  expect((await page.request.get(`/jobs/${jobId}`, { maxRedirects: 0 })).status()).toBe(308);
});

test("sources can be paused and resumed", async ({ page }) => {
  const source = "lever:ochre";
  await withDb(async (db) => {
    const { sources } = await import("@samepath/db");
    const { eq } = await import("drizzle-orm");
    await db.update(sources).set({ status: "active" }).where(eq(sources.name, source));
  });
  await signInAsAdmin(page, "/admin?tab=sources");
  const row = page.locator(".data-table tbody tr").filter({ hasText: source });
  await row.getByRole("button", { name: `Pause ${source}` }).click();
  await expect(row).toContainText("disabled");
  await row.getByRole("button", { name: `Resume ${source}` }).click();
  await expect(row).toContainText("active");
});

for (const colorScheme of ["light", "dark"] as const) {
  test(`every admin tab has no WCAG 2.2 AA violations (${colorScheme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme });
    await signInAsAdmin(page);
    for (const tab of ["overview", "review", "reports", "sources", "duplicates", "removed"]) {
      await page.goto(`/admin?tab=${tab}`);
      expect(await audit(page), tab).toEqual([]);
    }
  });
}

test("an admin reviews new photos and takes one down; the member sees why", async ({
  page,
  browser,
}, info) => {
  const { illustratedHeadshot } = await import("./photo-fixture");
  const member = await browser.newPage();
  const name = `Photo Person ${unique()}`;
  const handle = `e2e-photo-${unique().toLowerCase()}`;
  await signIn(member, freshEmail(info), "/profile");
  const card = member.locator("#card");
  await card.getByLabel("Show my card publicly").check();
  await card.getByLabel("Handle").fill(handle);
  await card.getByLabel("Name on the card").fill(name);
  await card.getByRole("button", { name: "Save card" }).click();
  await expect(member.getByRole("status").first()).toHaveText("Card settings saved.");
  await member
    .locator("#card")
    .getByLabel("Photo (optional)")
    .setInputFiles({ name: "me.jpg", mimeType: "image/jpeg", buffer: await illustratedHeadshot() });
  await member.locator("#card").getByRole("button", { name: "Upload photo" }).click();
  await expect(member.getByRole("status").first()).toHaveText("Photo saved.");

  // Only admins can load photos through the moderation route.
  const userPhotoSrc = await member.locator("#card .tcg-portrait img").getAttribute("src");
  expect(userPhotoSrc).toMatch(/^\/profile\/photo/);

  await signInAsAdmin(page, "/admin?tab=photos");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Photos");
  const tile = page.locator(".photo-tile").filter({ hasText: name });
  await expect(tile.getByRole("img")).toHaveAttribute("alt", `Uploaded by ${name}`);
  const adminSrc = (await tile.getByRole("img").getAttribute("src"))!;
  expect((await page.request.get(adminSrc)).status()).toBe(200);
  expect((await member.request.get(adminSrc)).status()).toBe(404);
  expect(await audit(page)).toEqual([]);

  await tile
    .getByLabel(`Reason for ${name}`)
    .selectOption("The photo includes contact details or text.");
  await tile.getByRole("button", { name: `Take down photo from ${name}` }).click();
  await expect(page.getByRole("status")).toHaveText(
    "Photo taken down. The card shows initials and the member sees why.",
  );
  await expect(page.locator(".photo-tile").filter({ hasText: name })).toHaveCount(0);

  await member.goto("/profile#card");
  await expect(member.locator(".photo-removed")).toContainText(
    "The photo includes contact details or text.",
  );
  await expect(member.locator("#card .tcg-monogram")).toBeVisible();
  await member.goto(`/p/${handle}`);
  await expect(member.locator(".tcg .tcg-portrait img")).toHaveCount(0);
  await member.close();
});

test("an employer promotes a role, an admin approves it, and it joins the home carousel", async ({
  page,
  browser,
}) => {
  // A context of its own: axe needs one to audit this page.
  const ctx = await browser.newContext({ baseURL: test.info().project.use.baseURL ?? "" });
  const employer = await ctx.newPage();
  await signIn(employer, `promo-${unique()}@sage.example`, "/employers/claim");
  await employer.getByRole("button", { name: "Claim Sage Payments" }).click();
  await employer.waitForURL(/dashboard/);
  await employer.getByRole("link", { name: "Promote a role" }).click();
  const headline = `Promo ${unique()} build payments people trust`;
  await employer.getByLabel("Headline").fill(headline);
  await expect(employer.locator(".promote-preview")).toContainText(headline);
  await employer.getByLabel("Pitch").fill("Small team, real ownership, pay listed on every role.");
  await employer.getByRole("button", { name: "Submit for review" }).click();
  await expect(employer.getByRole("status")).toHaveText(
    "Submitted. We review promotions within one business day.",
  );
  await expect(employer.locator(".promo-row").filter({ hasText: headline })).toContainText(
    "In review",
  );
  expect(await audit(employer)).toEqual([]);

  await signInAsAdmin(page, "/admin?tab=promotions");
  await page.getByRole("button", { name: `Approve promotion: ${headline}` }).click();
  await expect(page.getByRole("status")).toHaveText(
    "Promotion approved. It’s in the home page rotation now.",
  );

  await employer.reload();
  await expect(employer.locator(".promo-row").filter({ hasText: headline })).toContainText(
    "Running",
  );
  await employer.getByRole("button", { name: `Pause ${headline}` }).click();
  await expect(employer.getByRole("status")).toHaveText(
    "Paused. It’s off the home page until you resume it.",
  );
  await ctx.close();
});
