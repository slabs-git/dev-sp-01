import { expect, test } from "@playwright/test";
import { audit, freshEmail, signIn } from "./helpers";

// Public profile cards. Uses the demo cards (`pnpm --filter @samepath/worker demo`):
// demo-ren-okafor (legendary, indexable), demo-mae-lindqvist (rare), demo-ash-patel (common).

const uniqueHandle = () =>
  `e2e-${Date.now().toString(36)}-${Math.floor(Math.random() * 1e6).toString(36)}`;

test.describe("public cards", () => {
  test("make a card public, then see it as a stranger", async ({ page, browser }, info) => {
    await signIn(page, freshEmail(info), "/profile");
    await page.getByLabel("Headline").fill("Platform engineer who keeps the lights on");
    await page.getByLabel("Salary floor (USD a year)").fill("212,345");
    await page.getByRole("button", { name: "Save preferences" }).click();
    await expect(page.getByRole("status")).toHaveText("Preferences saved.");
    const form = page.locator("#add-block");
    await form.getByLabel("Role or project").fill("Platform Engineer");
    await form.getByLabel("Company or context").fill("Fernwood Labs");
    await form.getByLabel("Started").fill("2020-02");
    await form
      .getByLabel("Outcomes, one per line")
      .fill("Cut deploy time from 40 to 6 minutes\nRan 1,200 services, on budget");
    await form.getByLabel("Skills used").fill("Go, Kubernetes, Terraform");
    await form.getByRole("button", { name: "Add milestone" }).click();
    await expect(page.getByRole("status")).toHaveText("Milestone added.");

    // The owner sees strength, rarity and what to do next before going public.
    const card = page.locator("#card");
    await expect(card.getByText("Preview. Your card is private.")).toBeVisible();
    await expect(card.locator(".strength-label")).toContainText("/100");
    await expect(card.locator(".next-steps li").first()).toBeVisible();

    // Going public needs a valid handle.
    await card.getByLabel("Show my card publicly").check();
    await card.getByLabel("Handle").fill("admin");
    await card.getByLabel("Name on the card").fill("Pat Example");
    await card.getByRole("button", { name: "Save card" }).click();
    await expect(
      page.locator("#card").getByText("That handle is reserved. Try another."),
    ).toBeVisible();

    const handle = uniqueHandle();
    await page.locator("#card").getByLabel("Show my card publicly").check();
    await page.locator("#card").getByLabel("Handle").fill(handle);
    await page.locator("#card").getByLabel("Name on the card").fill("Pat Example");
    await page.locator("#card").getByText("Sage", { exact: true }).click();
    await page.locator("#card").getByLabel("Happy to mentor").check();
    await page.locator("#card").getByRole("button", { name: "Save card" }).click();
    await expect(page.getByRole("status").first()).toHaveText("Card settings saved.");
    await page.getByRole("link", { name: "View your public card" }).click();
    await expect(page).toHaveURL(new RegExp(`/p/${handle}$`));
    await expect(page.getByText("This is your public card.")).toBeVisible();
    // The owner gets share links and images sized for posts and stories.
    const share = page.getByRole("region", { name: "Share your card" });
    await share.getByText("Share on LinkedIn, X, Bluesky and more").click();
    await expect(share.getByRole("link", { name: /^LinkedIn/ })).toHaveAttribute(
      "href",
      new RegExp(`linkedin\\.com/sharing/share-offsite/\\?url=.*%2Fp%2F${handle}`),
    );
    await expect(share.getByRole("link", { name: /^Story/ })).toHaveAttribute(
      "href",
      `/p/${handle}/share/story?download=1`,
    );

    // A stranger sees the card, never the salary floor or email, and it isn't indexed by default.
    const stranger = await browser.newPage();
    try {
      await stranger.goto(`/p/${handle}`);
      await expect(stranger.getByRole("heading", { level: 1, name: "Pat Example" })).toBeVisible();
      await expect(stranger.locator(".tcg")).toHaveAttribute("data-finish", "sage");
      await expect(stranger.locator(".tcg .flair-chip")).toHaveText(["♥Happy to mentor"]);
      // Visitors can pass the card on, but the image downloads are the owner's.
      const share = stranger.getByRole("region", { name: "Share this card" });
      await share.getByText("Share on LinkedIn, X, Bluesky and more").click();
      await expect(share.getByRole("link", { name: /^Bluesky/ })).toBeVisible();
      await expect(share.locator(".share-images")).toHaveCount(0);
      await expect(stranger.getByText("This is your public card.")).toHaveCount(0);
      await expect(stranger.locator(".deck-card")).toHaveCount(1);
      await expect(stranger.locator(".deck-outcomes li")).toHaveText([
        "Measured: Cut deploy time from 40 to 6 minutes",
        "Measured: Ran 1,200 services, on budget",
      ]);
      const html = await stranger.content();
      expect(html).not.toMatch(/212,?345/);
      expect(html).not.toContain("@example.com");
      await expect(stranger.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
      await expect(stranger.getByRole("link", { name: "Start your profile" })).toBeVisible();
    } finally {
      await stranger.close();
    }

    // Turning it off takes it down.
    await page.goto("/profile#card");
    await page.locator("#card").getByLabel("Show my card publicly").uncheck();
    await page.locator("#card").getByRole("button", { name: "Save card" }).click();
    await expect(page.getByRole("status").first()).toHaveText("Card settings saved.");
    expect((await page.request.get(`/p/${handle}`)).status()).toBe(404);
  });

  test("add a certification with a link to check it", async ({ page }, info) => {
    await signIn(page, freshEmail(info), "/profile");
    const form = page.locator("#add-block");
    await form.getByLabel("Kind").selectOption("certification");
    await form.getByLabel("Role or project").fill("Google Data Analytics Certificate");
    await form.getByLabel("Company or context").fill("Google");
    await form.getByLabel("Started").fill("2025-03");
    await form.getByLabel(/Credential link/).fill("http://not-secure.example/x");
    await form.getByRole("button", { name: "Add milestone" }).click();
    await expect(page.getByRole("alert").filter({ hasText: "https link" })).toBeVisible();

    await form.getByLabel("Kind").selectOption("certification");
    await form.getByLabel("Role or project").fill("Google Data Analytics Certificate");
    await form.getByLabel("Company or context").fill("Google");
    await form.getByLabel("Started").fill("2025-03");
    await form.getByLabel(/Credential link/).fill("https://credentials.example.org/x");
    await form.getByRole("button", { name: "Add milestone" }).click();
    await expect(page.getByRole("status")).toHaveText("Milestone added.");

    const handle = uniqueHandle();
    const card = page.locator("#card");
    await card.getByLabel("Show my card publicly").check();
    await card.getByLabel("Handle").fill(handle);
    await card.getByLabel("Name on the card").fill("Jo Example");
    await card.getByRole("button", { name: "Save card" }).click();
    await expect(page.getByRole("status").first()).toHaveText("Card settings saved.");

    await page.goto(`/p/${handle}`);
    await expect(page.locator(".deck-card[data-kind='certification']")).toContainText(
      "Issued Mar 2025",
    );
    await expect(page.locator(".tcg .tcg-badge")).not.toHaveCount(0);
    await expect(page.getByRole("list", { name: "Badges" })).toContainText("Certified");
    await expect(page.locator(".achievement strong").getByText("Certified")).toBeVisible();
  });

  test("a handle belongs to one person", async ({ page }, info) => {
    await signIn(page, freshEmail(info), "/profile");
    const card = page.locator("#card");
    await card.getByLabel("Show my card publicly").check();
    await card.getByLabel("Handle").fill("Demo-Ren-Okafor");
    await card.getByLabel("Name on the card").fill("Someone Else");
    await card.getByRole("button", { name: "Save card" }).click();
    await expect(
      page.locator("#card").getByText("That handle is taken. Try another."),
    ).toBeVisible();
  });

  test("tiers follow completion and verification, not years of experience", async ({
    page,
    request,
  }) => {
    // A career changer with a career break: complete and vouched for, so Evergreen.
    await page.goto("/p/demo-mae-lindqvist");
    await expect(page).toHaveTitle(/Mae Lindqvist \(@demo-mae-lindqvist\)/);
    const tcg = page.locator(".tcg");
    await expect(tcg).toHaveAttribute("data-rarity", "evergreen");
    await expect(tcg.getByText("Evergreen")).toBeVisible();
    await expect(tcg.locator(".tcg-stats")).toContainText("Verified3");
    await expect(tcg.locator(".tcg-stats")).not.toContainText("Years");
    await expect(page.locator(".deck-card[data-kind='break']")).toContainText("Career break");
    await expect(page.locator(".deck-card[data-kind='volunteer'] .deck-proof")).toHaveText(
      "Vouched for by a client",
    );
    await expect(page.getByText("Whole story")).toBeVisible();
    await expect(page.locator(".achievement")).toHaveCount(11);
    await expect(tcg.locator(".flair-chip")).toHaveText(["↗Career changer", "♥Happy to mentor"]);
    await expect(tcg.locator(".tcg-badge")).toHaveCount(4);
    const certs = page.getByRole("region", { name: /Certifications/ });
    await expect(certs.locator(".cert strong")).toHaveText("Accessibility Core Competencies");
    await expect(
      certs.getByRole("link", { name: /Check with credentials\.example\.org/ }),
    ).toHaveAttribute("href", "https://credentials.example.org/demo-mae-a11y");
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /index, follow/);
    await expect(page.locator('meta[property="og:image"]')).toHaveAttribute(
      "content",
      /\/p\/demo-mae-lindqvist\/opengraph-image/,
    );
    // Proof never exposes the people or addresses behind it.
    expect(await page.content()).not.toContain("demo-proof");

    const og = await request.get("/p/demo-mae-lindqvist/opengraph-image");
    expect(og.status()).toBe(200);
    expect(og.headers()["content-type"]).toBe("image/png");

    for (const [format, width, height] of [
      ["wide", 1200, 630],
      ["square", 1080, 1080],
      ["story", 1080, 1920],
    ] as const) {
      const img = await request.get(`/p/demo-mae-lindqvist/share/${format}?download=1`);
      expect(img.status()).toBe(200);
      expect(img.headers()["content-type"]).toBe("image/png");
      expect(img.headers()["content-disposition"]).toContain(
        `samepath-demo-mae-lindqvist-${format}.png`,
      );
      // PNG width and height live at bytes 16-23 of the IHDR chunk.
      const png = await img.body();
      expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([width, height]);
    }
    expect((await request.get("/p/demo-mae-lindqvist/share/poster")).status()).toBe(404);
    expect((await request.get("/p/nobody-here/share/story")).status()).toBe(404);

    const sitemap = await (await request.get("/sitemap.xml")).text();
    expect(sitemap).toContain("/p/demo-mae-lindqvist");
    expect(sitemap).not.toContain("/p/demo-ren-okafor");

    // Seventeen years of work, but blocks without outcomes: Bloom, not the top.
    await page.goto("/p/demo-ren-okafor");
    await expect(page.locator(".tcg")).toHaveAttribute("data-rarity", "bloom");
    await expect(page.locator(".deck-proof").first()).toHaveText(
      "Verified with work email at ochre.example",
    );

    // A new graduate starts as a seed, with achievements already earned.
    await page.goto("/p/demo-ash-patel");
    await expect(page.locator(".tcg")).toHaveAttribute("data-rarity", "seed");
    // The card page shows the most telling badges first.
    await expect(page.locator(".achievement strong")).toHaveText(["Always learning", "First card"]);

    expect((await request.get("/p/nobody-here")).status()).toBe(404);
    expect((await request.get("/p/..%2Fadmin")).status()).toBe(404);
  });

  test("the card stays still for reduced motion and tilts otherwise", async ({
    page,
    isMobile,
  }) => {
    test.skip(isMobile, "tilt follows a mouse pointer");
    await page.goto("/p/demo-ren-okafor");
    const tcg = page.locator(".tcg");
    const box = (await tcg.boundingBox())!;
    await page.mouse.move(box.x + box.width * 0.9, box.y + box.height * 0.1);
    await expect.poll(() => tcg.evaluate((el) => getComputedStyle(el).transform)).not.toBe("none");

    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.reload();
    await page.mouse.move(box.x + box.width * 0.9, box.y + box.height * 0.1);
    await page.waitForTimeout(200);
    expect(await tcg.evaluate((el) => getComputedStyle(el).transform)).toBe("none");
    expect(await tcg.evaluate((el) => getComputedStyle(el).animationName)).toBe("none");
  });

  test("no horizontal scroll at phone width", async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 800 });
    await page.goto("/p/demo-ren-okafor");
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      360,
    );
  });
});

for (const colorScheme of ["light", "dark"] as const) {
  test.describe(`${colorScheme} theme accessibility`, () => {
    test.use({ colorScheme });
    test("public cards have no WCAG 2.2 AA violations", async ({ page }) => {
      for (const h of ["demo-ren-okafor", "demo-mae-lindqvist", "demo-ash-patel"]) {
        await page.goto(`/p/${h}`);
        expect(await audit(page), h).toEqual([]);
      }
    });
  });
}

test("each next step on the card links to the field that fixes it", async ({ page }, info) => {
  await signIn(page, freshEmail(info), "/profile");
  const steps = page.locator("#card .next-steps");
  const headline = steps.getByRole("link", { name: "Write a headline of at least 20 characters" });
  await expect(headline).toHaveAttribute("href", "#pref-headline");
  // Every step points at something on the page.
  const hrefs = await steps
    .getByRole("link")
    .evaluateAll((links) => links.map((a) => a.getAttribute("href") ?? ""));
  expect(hrefs).toHaveLength(3);
  for (const href of hrefs) await expect(page.locator(href)).toHaveCount(1);
  await headline.click();
  await expect(page).toHaveURL(/#pref-headline$/);
  await expect(page.getByLabel("Headline")).toBeInViewport();
  expect(await audit(page)).toEqual([]);
});
