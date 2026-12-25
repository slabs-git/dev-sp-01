import { devices, expect, test, type Locator, type Page } from "@playwright/test";
import { audit, freshEmail, openJobFromResults, signIn, openRole } from "./helpers";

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

test("filters sit in one row of pills; on phones results still start on the first screen", async ({
  page,
  isMobile,
}) => {
  await page.goto("/jobs?q=engineer");
  const form = page.getByRole("search", { name: "Search and filter jobs" });
  await expect(form.getByLabel("Role or skill")).toBeVisible();
  const pills = form.getByRole("group", { name: "Filters" });
  await expect(pills.locator("summary")).toHaveText([
    "Skills",
    "Field",
    "Work arrangement",
    "Level",
    "Industry",
    "Date posted",
    "Pay",
  ]);
  // Options stay folded until a pill is opened.
  const remote = form.getByRole("checkbox", { name: /^Remote/ });
  await expect(remote).toBeHidden();
  if (isMobile) {
    const first = (await page.locator(".job-card").first().boundingBox())!;
    expect(first.y).toBeLessThan(page.viewportSize()!.height);
  }
  await pills.locator("summary", { hasText: "Work arrangement" }).click();
  await expect(remote).toBeVisible();
  await expect(remote).toBeInViewport();
  await page.keyboard.press("Escape");
  await expect(remote).toBeHidden();
  // With filters applied, the pills say so, and every size shows them as chips above the
  // results; a chip removes its filter.
  await page.goto("/jobs?remote=remote&paid=1");
  await expect(pills.locator("details[data-active]")).toHaveCount(2);
  const chips = page.getByRole("list", { name: "Your search" });
  await expect(chips.getByRole("link")).toHaveText(["Remote", "Lists pay", "Clear all"]);
  await chips.getByRole("link", { name: "Remove Lists pay" }).click();
  await expect(page).toHaveURL(/\/jobs\?remote=remote$/);
  await expect(chips.getByRole("link")).toHaveText(["Remote"]);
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
  await openJobFromResults(page, "Senior Backend Engineer");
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
  await form.getByRole("button", { name: "Add milestone" }).click();
  await expect(page.getByRole("status")).toHaveText("Milestone added.");
  // With a block, the card leads again.
  await expect(page.locator(".profile-welcome")).toHaveCount(0);

  await page.goto(jobUrl);
  const match = page.locator(".match");
  await expect(match.getByRole("heading", { level: 2 })).toHaveText(
    "You have 2 of 3 skills this role names",
  );
  await expect(match.locator(".has")).toHaveText([
    "✓ Go (on your profile)",
    "✓ Kafka (on your profile)",
  ]);
  await expect(match.locator(".lacks")).toHaveText(["PostgreSQL (not on your profile)"]);
  // Get ready: skills only stated come first, then the gap.
  await expect(match.getByRole("heading", { name: "Get ready for this role" })).toBeVisible();
  await expect(match.locator(".match-prep-list li")).toHaveText([
    /^Show your Go\./,
    /^Show your Kafka\./,
    /^Have an answer on PostgreSQL\./,
  ]);
  expect(await audit(page)).toEqual([]);

  // An outcome on the milestone shows the skills: they lose their "show" step and say Shown.
  await page.goto("/profile");
  const add = page.locator("#add-block");
  await add.getByLabel("Role or project").fill("Platform Engineer");
  await add.getByLabel("Skills used").fill("Go");
  await add.getByLabel(/Outcomes/).fill("Cut p99 latency 40%");
  await add.getByRole("button", { name: "Add milestone" }).click();
  await expect(page.getByRole("status")).toHaveText("Milestone added.");
  await page.goto(jobUrl);
  await expect(match.locator(".has").first()).toContainText("Go · Shown");
  await expect(match.locator(".match-prep-list li")).toHaveText([
    /^Show your Kafka\./,
    /^Have an answer on PostgreSQL\./,
  ]);

  // Search results say the same thing in brief: the fit line counts the skills with proof.
  await page.goto("/jobs?q=Senior+Backend+Engineer");
  const row = page.locator(".job-card", { hasText: "Senior Backend Engineer" }).first();
  await expect(row.locator(".fit-count")).toContainText("1 with proof");
  expect(await audit(page)).toEqual([]);
});

test("the employer page says what employers get", async ({ page }) => {
  await page.goto("/employers");
  const get = page.getByRole("region", { name: "What you get" });
  await expect(get.getByRole("heading", { level: 3 })).toHaveText([
    "Post a role in minutes",
    "People apply with their profile",
    "One board from new to hired",
  ]);
  expect(await audit(page)).toEqual([]);
});

test("phones keep skills and Apply in reach on a job page", async ({ page, isMobile }) => {
  await page.goto("/jobs?q=Senior+Backend+Engineer");
  await openJobFromResults(page, "Senior Backend Engineer");
  await expect(page).toHaveURL(/\/jobs\/[0-9a-f-]{36}\//);
  const bar = page.locator(".apply-bar");
  if (!isMobile) {
    await expect(bar).toBeHidden();
    return;
  }
  await expect(bar).toContainText(/skills? asked for/);
  const apply = bar.getByRole("link", { name: /^Apply at Fernwood Labs’s site/ });
  await expect(apply).toHaveAttribute("href", /\/jobs\/[0-9a-f-]{36}\/apply$/);
  // It sits directly above the tab bar and stays there while scrolling.
  const nav = (await page.getByRole("navigation", { name: "Main" }).boundingBox())!;
  const before = (await bar.boundingBox())!;
  expect(Math.round(before.y + before.height)).toBe(Math.round(nav.y));
  await page.mouse.wheel(0, 900);
  await expect
    .poll(async () => Math.round((await bar.boundingBox())!.y))
    .toBe(Math.round(before.y));
  // The end of the page clears both bars.
  await page.locator(".site-footer-links").scrollIntoViewIfNeeded();
  const footer = (await page.locator(".site-footer-links").boundingBox())!;
  expect(footer.y + footer.height).toBeLessThanOrEqual(before.y + 1);
  expect(await audit(page)).toEqual([]);
});

test("phones: employers get a Hiring tab, page tabs stay readable, and rows are easy to tap", async ({
  page,
  isMobile,
}) => {
  test.skip(!isMobile, "phone layout");
  await signIn(page, `tabs-${String(Date.now())}@fernwood.example`, "/employers/claim");
  await page.getByRole("button", { name: "Claim Fernwood Labs" }).click();
  await page.waitForURL(/dashboard/);
  await page.reload();
  const nav = page.getByRole("navigation", { name: "Main" });
  await expect(nav.getByRole("link", { name: "Hiring" })).toHaveAttribute("aria-current", "page");
  await expect(nav.getByRole("link", { name: "Saved" })).toHaveCount(0);

  // Page tabs (Saved) keep their normal text size: the tab bar's styles don't leak into them.
  await page.goto("/saved");
  const size = await page
    .locator(".tabs .tab")
    .first()
    .evaluate((e) => parseFloat(getComputedStyle(e).fontSize));
  expect(size).toBeGreaterThanOrEqual(14);

  // Tick rows are at least 44px tall, and fields don't trigger iOS zoom.
  await page.goto("/notifications");
  const row = (await page.locator(".notif-type").first().boundingBox())!;
  expect(row.height).toBeGreaterThanOrEqual(44);
  await page.goto("/profile");
  const font = await page
    .getByLabel("Headline")
    .evaluate((e) => parseFloat(getComputedStyle(e).fontSize));
  expect(font).toBeGreaterThanOrEqual(16);
});

test("the site can be added to a phone's home screen", async ({ page, request }) => {
  const res = await request.get("/manifest.webmanifest");
  expect(res.status()).toBe(200);
  const manifest = (await res.json()) as {
    display: string;
    start_url: string;
    icons: { src: string; purpose?: string }[];
  };
  expect(manifest).toMatchObject({ display: "standalone", start_url: "/" });
  expect(manifest.icons.some((i) => i.purpose === "maskable")).toBe(true);
  for (const icon of manifest.icons)
    expect((await request.get(icon.src)).headers()["content-type"]).toBe("image/png");
  await page.goto("/");
  await expect(page.locator('link[rel="manifest"]')).toHaveAttribute(
    "href",
    "/manifest.webmanifest",
  );
  await expect(page.locator('meta[name="viewport"]')).toHaveAttribute(
    "content",
    /viewport-fit=cover/,
  );
  await expect(page.locator('link[rel="apple-touch-icon"]')).toHaveCount(1);
});

test("phones: no page is wider than the screen", async ({ page, isMobile, browser }) => {
  test.skip(!isMobile, "phone layout");
  test.setTimeout(90_000);
  const device = page.viewportSize()!.width;
  // A page wider than the screen makes phone browsers zoom out, which shrinks text and
  // misplaces taps; innerWidth grows past the device width when that happens.
  const fits = async (p: typeof page, name: string) => {
    await p.waitForLoadState("networkidle");
    const w = await p.evaluate(() =>
      Math.max(window.innerWidth, document.documentElement.scrollWidth),
    );
    expect(w, name).toBeLessThanOrEqual(device);
  };
  for (const path of [
    "/",
    "/jobs?q=engineer",
    "/companies/fernwood.example",
    "/browse",
    "/p/demo-mae-lindqvist",
    "/employers",
    "/privacy",
  ]) {
    await page.goto(path);
    await fits(page, path);
  }
  await signIn(page, freshEmail(test.info()), "/profile");
  await fits(page, "new profile");
  const form = page.locator("#add-block");
  await form.getByLabel("Role or project").fill("Backend Engineer");
  await form.getByLabel("Skills used").fill("Go, Kafka");
  await form.getByRole("button", { name: "Add milestone" }).click();
  await expect(page.getByRole("status")).toHaveText("Milestone added.");
  await page.locator(".block-card").getByText("Verify this milestone").click();
  await fits(page, "profile with verification open");
  for (const path of ["/saved", "/notifications", "/account"]) {
    await page.goto(path);
    await fits(page, path);
  }
  const ctx = await browser.newContext({
    ...devices["Pixel 7"],
    baseURL: test.info().project.use.baseURL ?? "",
  });
  const employer = await ctx.newPage();
  await signIn(employer, `fit-${String(Date.now())}@fernwood.example`, "/employers/claim");
  await employer.getByRole("button", { name: "Claim Fernwood Labs" }).click();
  await employer.waitForURL(/dashboard/);
  await fits(employer, "dashboard");
  for (const path of [
    "/employers/promote",
    "/employers/post",
    "/employers/candidates?skills=Go",
    "/employers/outreach",
    "/employers/team",
    "/employers/company",
  ]) {
    await employer.goto(path);
    await fits(employer, path);
  }
  await employer.goto("/employers/dashboard");
  await openRole(employer, "Senior Backend Engineer");
  await fits(employer, "role page");
  await employer.goto(
    `${employer.url().replace(/\?.*$/, "")}/pipeline${new URL(employer.url()).search}`,
  );
  await fits(employer, "pipeline");
  await ctx.close();
});

test("phones: sort links are big enough to tap", async ({ page, isMobile }) => {
  test.skip(!isMobile, "phone layout");
  // Apple and Google both ask for about 44px; these were 18px tall before.
  const tall = async (link: ReturnType<typeof page.getByRole>, name: string) => {
    const box = await link.boundingBox();
    expect(box?.height ?? 0, name).toBeGreaterThanOrEqual(44);
  };
  await page.goto("/jobs?q=engineer");
  const sort = page.getByRole("navigation", { name: "Sort results" });
  await tall(sort.getByRole("link", { name: "Newest" }), "Newest");
  await tall(sort.getByRole("link", { name: "Highest pay" }), "Highest pay");
  await page.goto("/companies");
  await tall(
    page.getByRole("navigation", { name: "Sort companies" }).getByRole("link").first(),
    "company sort",
  );
  await audit(page);
});

test.describe("keyboard", () => {
  /** Press "/" until the box has focus: the shortcut's listener attaches once the page hydrates. */
  const slashTo = async (page: Page, box: Locator) =>
    expect(async () => {
      await page.keyboard.press("/");
      await expect(box).toBeFocused({ timeout: 500 });
    }).toPass({ timeout: 10_000 });

  test('"/" jumps to the job search box, but not while typing', async ({ page }, info) => {
    await page.goto("/");
    const home = page.getByRole("search", { name: "Search jobs" }).getByLabel("Role or skill");
    await slashTo(page, home);
    await home.fill(""); // a retried press may have typed a "/" once the box had focus
    await page.keyboard.type("nurse/");
    await expect(home).toHaveValue("nurse/");
    // Phones fold the results page's box into the filter sheet and hide the header box; a
    // keyboard shortcut is for wide screens anyway.
    if (info.project.name !== "desktop") return;

    await page.goto("/jobs?q=engineer");
    const results = page
      .getByRole("search", { name: "Search and filter jobs" })
      .getByLabel("Role or skill");
    await slashTo(page, results);

    // Pages without their own box use the header one.
    await page.goto("/companies");
    await slashTo(page, page.getByRole("searchbox", { name: "Search all jobs" }));
  });
});
