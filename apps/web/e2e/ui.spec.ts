import { expect, test } from "@playwright/test";
import { audit, freshEmail, signIn } from "./helpers";

// Navigation, phone layout and the smaller touches: current-page state, the tab bar, folded
// filters, company monograms, "how you match" and the new-profile order.

test("navigation shows where you are; phones get a tab bar within thumb reach", async ({
  page,
  isMobile,
}) => {
  await page.goto("/jobs");
  const nav = page.getByRole("navigation", { name: "Main" });
  await expect(nav).toHaveCount(1);
  await expect(nav.getByRole("link", { name: "Jobs" })).toHaveAttribute("aria-current", "page");
  await expect(nav.getByRole("link", { name: "Companies" })).not.toHaveAttribute(
    "aria-current",
    "page",
  );
  if (isMobile) {
    await expect(nav).toHaveClass(/tabbar/);
    // Fixed to the bottom edge, with tap targets of at least 44px.
    const box = (await nav.boundingBox())!;
    const viewport = page.viewportSize()!;
    expect(Math.round(box.y + box.height)).toBe(viewport.height);
    const tab = (await nav.getByRole("link", { name: "Jobs" }).boundingBox())!;
    expect(tab.height).toBeGreaterThanOrEqual(44);
    // The page's last content clears the bar.
    await page.locator(".site-footer").scrollIntoViewIfNeeded();
    const footer = (await page.locator(".site-footer-links").boundingBox())!;
    expect(footer.y + footer.height).toBeLessThanOrEqual(box.y + 1);
  }
  await nav.getByRole("link", { name: "Companies" }).click();
  await expect(page).toHaveURL(/\/companies$/);
  await expect(nav.getByRole("link", { name: "Companies" })).toHaveAttribute(
    "aria-current",
    "page",
  );
});

test("on phones, results come before filters; the extra filters open on request", async ({
  page,
  isMobile,
}) => {
  await page.goto("/jobs?q=engineer");
  const form = page.getByRole("search", { name: "Search and filter jobs" });
  await expect(form.getByLabel("Role or skill")).toBeVisible();
  const remote = form.getByLabel("Remote", { exact: true });
  if (isMobile) {
    await expect(remote).toBeHidden();
    // The first result is on the first screen.
    const first = (await page.locator(".job-card").first().boundingBox())!;
    expect(first.y).toBeLessThan(page.viewportSize()!.height);
    await form.getByText("More filters").click();
    await expect(remote).toBeVisible();
  } else {
    await expect(remote).toBeVisible();
    await expect(form.getByText("More filters")).toBeHidden();
  }
  // With a filter applied, the section stays open and says how many are on.
  await page.goto("/jobs?remote=remote&paid=1");
  await expect(form.getByLabel("Remote", { exact: true })).toBeVisible();
  if (isMobile) await expect(form.getByText(/More filters · 2 on/)).toBeVisible();
});

test("job cards carry a company monogram that stays the same colour", async ({ page }) => {
  await page.goto("/jobs?q=engineer");
  const marks = page.locator(".job-card", { hasText: "Fernwood Labs" }).locator(".job-card-mark");
  await expect(marks.first()).toHaveText("FL");
  const tones = await marks.evaluateAll((els) => [
    ...new Set(els.map((e) => e.getAttribute("data-tone"))),
  ]);
  expect(tones).toHaveLength(1);
});

test("a job page shows how your skills match, and a new profile starts with its first block", async ({
  page,
}, info) => {
  // Signed out: a quiet prompt.
  await page.goto("/jobs?q=Senior+Backend+Engineer");
  await page.locator(".job-card a", { hasText: "Senior Backend Engineer" }).first().click();
  await expect(page.getByRole("region", { name: "How you match" })).toContainText(
    "Sign in to see how you match",
  );
  const jobUrl = page.url();

  await signIn(page, freshEmail(info), "/profile");
  // New profile: the first block comes before the card.
  await expect(page.locator(".profile-welcome")).toBeVisible();
  const order = await page.evaluate(() => {
    const blocks = document.querySelector("#blocks")!;
    const card = document.querySelector("#card")!;
    return !!(blocks.compareDocumentPosition(card) & Node.DOCUMENT_POSITION_FOLLOWING);
  });
  expect(order).toBe(true);

  await page.goto(jobUrl);
  await expect(page.getByRole("region", { name: "How you match" })).toContainText(
    "Add your skills to see how you match",
  );

  await page.goto("/profile");
  const form = page.locator("#add-block");
  await form.getByLabel("Role or project").fill("Backend Engineer");
  await form.getByLabel("Skills used").fill("Go, Kafka");
  await form.getByRole("button", { name: "Add block" }).click();
  await expect(page.getByRole("status")).toHaveText("Block added.");
  // With a block, the card leads again.
  await expect(page.locator(".profile-welcome")).toHaveCount(0);

  await page.goto(jobUrl);
  const match = page.locator(".match");
  await expect(match.getByRole("heading")).toHaveText("You have 2 of 3 skills this role names");
  await expect(match.locator(".has")).toHaveText([
    "✓ Go (on your profile)",
    "✓ Kafka (on your profile)",
  ]);
  await expect(match.locator(".lacks")).toHaveText(["PostgreSQL (not on your profile)"]);
  expect(await audit(page)).toEqual([]);
});

test("the employer page says what employers get", async ({ page }) => {
  await page.goto("/employers");
  const get = page.getByRole("region", { name: "What you get" });
  await expect(get.getByRole("heading", { level: 3 })).toHaveText([
    "A control panel for every role",
    "Candidates who asked to be found",
    "The top of the home page",
    "A fair first look",
  ]);
  expect(await audit(page)).toEqual([]);
});
