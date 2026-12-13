import { expect, test } from "@playwright/test";
import { audit, freshEmail, signIn, withDb } from "./helpers";

// Home: the promoted carousel, the feed, and notifications. Uses the demo data, which has three
// approved promotions and a week of saves and views.

const unique = () => `${Date.now().toString(36)}${Math.floor(Math.random() * 1e6).toString(36)}`;

test("the promoted carousel is labelled, controllable, and counts clicks", async ({ page }) => {
  await page.goto("/");
  const carousel = page.getByRole("region", { name: "Promoted roles" });
  await expect(carousel).toBeVisible();
  const visible = carousel.locator(".promo-slide:not([hidden])");
  await expect(visible).toHaveCount(1);
  await expect(visible).toContainText("Promoted");
  await expect(visible).toHaveAttribute("aria-label", /^1 of 3$/);

  await carousel.getByRole("button", { name: "Next slide" }).click();
  await expect(carousel.locator(".promo-slide:not([hidden])")).toHaveAttribute(
    "aria-label",
    "2 of 3",
  );
  await carousel.getByRole("button", { name: /^Show slide 3/ }).click();
  await expect(carousel.locator(".promo-slide:not([hidden])")).toHaveAttribute(
    "aria-label",
    "3 of 3",
  );
  await expect(carousel.getByRole("button", { name: /^Show slide 3/ })).toHaveAttribute(
    "aria-current",
    "true",
  );

  const headline = (
    await carousel.locator(".promo-slide:not([hidden]) .promo-headline").innerText()
  ).trim();
  const clicksBefore = await withDb(async (db) => {
    const { sql } = await import("drizzle-orm");
    const rows = await db.execute<{ clicks: number }>(
      sql`select clicks from promotions where headline = ${headline}`,
    );
    return Number(rows[0]?.clicks ?? 0);
  });
  await carousel
    .locator(".promo-slide:not([hidden])")
    .getByRole("link", { name: /See the role and pay/ })
    .click();
  await expect(page).toHaveURL(/\/jobs\/[0-9a-f-]{36}\//);
  const clicksAfter = await withDb(async (db) => {
    const { sql } = await import("drizzle-orm");
    const rows = await db.execute<{ clicks: number }>(
      sql`select clicks from promotions where headline = ${headline}`,
    );
    return Number(rows[0]?.clicks ?? 0);
  });
  // The desktop and mobile runs click in parallel, so at least one more.
  expect(clicksAfter).toBeGreaterThanOrEqual(clicksBefore + 1);
});

test("the carousel stays still for reduced motion", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  const carousel = page.getByRole("region", { name: "Promoted roles" });
  await expect(carousel.getByRole("button", { name: "Pause slides" })).toHaveCount(0);
  await page.waitForTimeout(7500);
  await expect(carousel.locator(".promo-slide:not([hidden])")).toHaveAttribute(
    "aria-label",
    "1 of 3",
  );
});

test("signed out, the feed shows the latest jobs and what's trending", async ({ page }) => {
  await page.goto("/");
  const feed = page.getByRole("region", { name: "Your feed" });
  await expect(feed.getByRole("navigation", { name: "Feed" }).getByRole("link")).toHaveText([
    "Latest",
    "Trending",
  ]);
  await expect(feed.locator(".job-card").first()).toBeVisible();
  await feed.getByRole("link", { name: "Trending" }).click();
  await expect(page).toHaveURL(/feed=trending/);
  await expect(page.locator(".feed-reason").first()).toContainText(
    /Saved by \d+ (person|people) this week|Getting attention/,
  );
  await expect(page.getByRole("heading", { name: "Make this feed yours" })).toBeVisible();
});

test("signed in, For you explains each match, and the bell leads to notifications", async ({
  page,
  browser,
}, info) => {
  const email = freshEmail(info);
  const blockTitle = `Platform Engineer ${unique()}`;
  await signIn(page, email, "/profile");
  await page.goto("/");
  await expect(
    page.getByRole("region", { name: "Your feed" }).getByText("Tell us your skills"),
  ).toBeVisible();

  await page.goto("/profile");
  // Locations keep "City, ST" together; semicolons separate places.
  await page.getByLabel("Headline").fill("Platform engineer who keeps event pipelines boring");
  await page.getByLabel("Target roles").fill("Backend engineer");
  await page.getByLabel("Locations").fill("Denver, CO; Remote");
  await page.getByLabel(/^Open to work/).check();
  await page.getByRole("button", { name: "Save preferences" }).click();
  await expect(page.getByLabel("Locations")).toHaveValue("Denver, CO, Remote");
  const form = page.locator("#add-block");
  await form.getByLabel("Role or project").fill(blockTitle);
  await form
    .getByLabel("Outcomes, one per line")
    .fill("Moved billing to Kafka with 0 lost events in a year");
  await form.getByLabel("Skills used").fill("Go, PostgreSQL, Kafka, Docker, Redis");
  await form.getByRole("button", { name: "Add milestone" }).click();
  await expect(page.getByRole("status")).toHaveText("Milestone added.");

  await page.goto("/");
  const first = page.locator(".feed-item").first();
  await expect(first.locator(".feed-reason")).toContainText(/Matches your (Go|PostgreSQL|Kafka)/);
  await expect(page.getByRole("link", { name: "Notifications" })).toBeVisible();

  // An employer invites them; the bell shows it and the notification opens their invitations.
  const employer = await browser.newPage();
  await signIn(employer, `notif-${unique()}@fernwood.example`, "/employers/claim");
  await employer.getByRole("button", { name: "Claim Fernwood Labs" }).click();
  await employer.waitForURL(/dashboard/);
  await employer
    .locator(".roles .role")
    .filter({ hasText: "Senior Backend Engineer" })
    .getByRole("link", { name: "Senior Backend Engineer", exact: true })
    .click();
  const card = employer.locator(".cand").filter({ hasText: blockTitle });
  await card.getByText("Invite to apply").click();
  await card.getByRole("button", { name: /^Send invite/ }).click();
  await expect(employer.getByRole("status").first()).toContainText("Invite sent.");

  await page.goto("/");
  await expect(page.getByRole("link", { name: "Notifications, 1 unread" })).toBeVisible();
  await page.getByRole("link", { name: "Notifications, 1 unread" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Notifications");
  await expect(page.locator(".notif.is-unread")).toContainText(
    "Fernwood Labs invited you to apply",
  );
  expect(await audit(page)).toEqual([]);
  await page.locator(".notif.is-unread").getByRole("link").click();
  await expect(page).toHaveURL(/\/invitations\//);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Fernwood Labs invited you to apply",
  );
  await expect(page.getByRole("link", { name: "Notifications", exact: true })).toBeVisible();

  // "Not interested": the employer sees the reply and gets a notification of their own.
  await page.getByRole("button", { name: "Not interested" }).click();
  await expect(page.getByRole("status").first()).toContainText(
    "They’ve been told you’re not interested",
  );
  await page.goto("/profile");
  await expect(page.locator("#invitations")).toContainText("Senior Backend Engineer");
  await expect(page.locator("#invitations")).toContainText("You said you’re not interested.");
  await employer.reload();
  await expect(employer.locator(".cand").filter({ hasText: blockTitle })).toContainText(
    "Not interested right now",
  );
  await employer.goto("/notifications");
  await expect(employer.locator(".notif").first()).toContainText(
    "A candidate isn’t interested right now",
  );
  await employer.close();

  // Push settings: account notices can't be muted; the rest can.
  await page.goto("/notifications#settings");
  await expect(page.getByLabel(/Account notices/)).toBeDisabled();
  await page.getByLabel("New jobs that match your skills").uncheck();
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Saved.")).toBeVisible();
  await expect(page.getByLabel("New jobs that match your skills")).not.toBeChecked();
});

test("push subscriptions need a signed-in, same-origin request", async ({ request }) => {
  expect(
    (
      await request.post("/api/push", { data: { endpoint: "https://push.example.com/x" } })
    ).status(),
  ).toBe(403);
  expect((await request.post("/api/promotions", { data: { seen: [] } })).status()).toBe(403);
});

for (const colorScheme of ["light", "dark"] as const) {
  test.describe(`${colorScheme} theme accessibility`, () => {
    test.use({ colorScheme });
    test("home with carousel and feed has no WCAG 2.2 AA violations", async ({ page }) => {
      await page.goto("/");
      expect(await audit(page)).toEqual([]);
      await page.goto("/?feed=trending");
      expect(await audit(page)).toEqual([]);
    });
  });
}
