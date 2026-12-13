import { expect, test, type Browser } from "@playwright/test";
import { audit, freshEmail, magicLinkFor, signIn } from "./helpers";

// Verifying blocks: a work-email link, and vouches from people who know the work. Neither needs the
// recipient to have an account; the card shows the domain or relationship, never an address.

const stamp = () => `${Date.now().toString(36)}${Math.floor(Math.random() * 1e6).toString(36)}`;

/** Open an emailed link as someone who isn't signed in. */
async function openLinkAsRecipient(browser: Browser, email: string) {
  const context = await browser.newContext({ baseURL: test.info().project.use.baseURL ?? "" });
  const page = await context.newPage();
  // Links use the configured site URL; open the same path on the server under test.
  const link = new URL(await magicLinkFor(email));
  expect(link.pathname).toMatch(/^\/verify\/[A-Za-z0-9_-]{43}$/);
  await page.goto(link.pathname);
  return page;
}

test("verify a block by work email and by a vouch, then show it on the card", async ({
  page,
  browser,
}, info) => {
  const me = freshEmail(info);
  await signIn(page, me, "/profile");
  const form = page.locator("#add-block");
  await form.getByLabel("Kind").selectOption("volunteer");
  await form.getByLabel("Role or project").fill("Support volunteer");
  await form.getByLabel("Company or context").fill("Fernwood Labs");
  await form.getByLabel("Outcomes, one per line").fill("Answered 30 questions a week on the forum");
  await form.getByRole("button", { name: "Add milestone" }).click();
  await expect(page.getByRole("status")).toHaveText("Milestone added.");

  const block = page.locator(".block-card", { hasText: "Support volunteer" });
  await expect(block).toContainText("Fernwood Labs · Volunteering");
  await block.getByText("Verify this milestone").click();

  // Personal email can't show where someone worked; the message points to vouching instead.
  await block.getByLabel("Your work email there").fill("someone@gmail.com");
  await block.getByRole("button", { name: "Send link" }).click();
  await expect(
    page.locator(".block-card", { hasText: "Support volunteer" }).getByRole("alert"),
  ).toContainText("ask someone to vouch instead");

  const work = `e2e-${stamp()}@fernwood.example`;
  const panel = () => page.locator(".block-card", { hasText: "Support volunteer" });
  await panel().getByLabel("Your work email there").fill(work);
  await panel().getByRole("button", { name: "Send link" }).click();
  await expect(panel().getByRole("status")).toContainText("Link sent.");
  await expect(panel().locator(".verify-requests li")).toContainText(["Waiting"]);

  const inbox = await openLinkAsRecipient(browser, work);
  await expect(inbox.getByRole("heading", { level: 1 })).toHaveText(
    "Confirm your fernwood.example address",
  );
  await expect(inbox.getByText("Answered 30 questions a week on the forum")).toBeVisible();
  expect(await audit(inbox)).toEqual([]);
  await inbox.getByRole("button", { name: "Yes, this is my work address" }).click();
  await expect(inbox.getByRole("heading", { level: 1 })).toHaveText("Thank you");
  // A second visit can't change the answer.
  await inbox.reload();
  await expect(inbox.getByRole("button", { name: "This wasn’t me" })).toHaveCount(0);
  await inbox.close();

  // You can't vouch for yourself.
  await page.goto("/profile");
  await panel().getByText("Verified 1×").click();
  await panel().getByLabel("Someone who knows this work").fill(me);
  await panel().getByRole("button", { name: "Ask to vouch" }).click();
  await expect(panel().getByRole("alert")).toHaveText(
    "Ask someone else. You can’t vouch for yourself.",
  );

  const manager = `e2e-voucher-${stamp()}@example.org`;
  await panel().getByLabel("Someone who knows this work").fill(manager);
  await panel().getByLabel("How they know it").selectOption("manager");
  await panel().getByRole("button", { name: "Ask to vouch" }).click();
  await expect(panel().getByRole("status")).toContainText("Request sent.");

  const voucher = await openLinkAsRecipient(browser, manager);
  await expect(voucher.getByRole("heading", { level: 1 })).toHaveText(/^Vouch for /);
  await voucher.getByRole("button", { name: "I vouch for this work" }).click();
  await expect(voucher.getByRole("heading", { level: 1 })).toHaveText("Thank you");
  await voucher.close();

  // Someone else declines; nothing is added.
  const stranger = `e2e-stranger-${stamp()}@example.org`;
  await page.goto("/profile");
  await panel().getByText("Verified 2×").click();
  await panel().getByLabel("Someone who knows this work").fill(stranger);
  await panel().getByRole("button", { name: "Ask to vouch" }).click();
  const declined = await openLinkAsRecipient(browser, stranger);
  await declined.getByRole("button", { name: "I can’t vouch for this" }).click();
  await expect(declined.getByRole("heading", { level: 1 })).toHaveText("Declined");
  await declined.close();

  await page.goto("/profile");
  await expect(panel().locator("summary")).toContainText("Verified 2×");
  await expect(page.locator(".strength-parts")).toContainText("Verified30/35");

  // On the public card: the proof shows, the addresses don't.
  const handle = `e2e-${stamp()}`;
  const card = page.locator("#card");
  await card.getByLabel("Show my card publicly").check();
  await card.getByLabel("Handle").fill(handle);
  await card.getByLabel("Name on the card").fill("Robin Example");
  await card.getByRole("button", { name: "Save card" }).click();
  await expect(page.getByRole("status").first()).toHaveText("Card settings saved.");

  const visitor = await browser.newPage({ baseURL: test.info().project.use.baseURL ?? "" });
  await visitor.goto(`/p/${handle}`);
  await expect(visitor.locator(".deck-proof li")).toHaveText([
    "Verified with work email at fernwood.example",
    "Vouched for by a manager",
  ]);
  await expect(visitor.locator(".tcg-stats")).toContainText("Verified2");
  const html = await visitor.content();
  for (const address of [work, manager, stranger, me]) expect(html).not.toContain(address);
  await visitor.close();

  // The owner can take a verification down again.
  await panel().getByText("Verified 2×").click();
  await panel()
    .getByRole("button", { name: `Remove vouch ${manager}` })
    .click();
  await expect(panel().getByRole("status")).toHaveText("Removed.");
  await expect(panel().locator("summary")).toContainText("Verified 1×");
});

test("career breaks have no verification and unknown links are a 404", async ({
  page,
  request,
}, info) => {
  await signIn(page, freshEmail(info), "/profile");
  const form = page.locator("#add-block");
  await form.getByLabel("Kind").selectOption("break");
  await form.getByLabel("Role or project").fill("Caring for family");
  await form.getByRole("button", { name: "Add milestone" }).click();
  const block = page.locator(".block-card", { hasText: "Caring for family" });
  await expect(block).toContainText("Career break");
  await expect(block.getByText("Verify this milestone")).toHaveCount(0);

  expect((await request.get(`/verify/${"x".repeat(43)}`)).status()).toBe(404);
  expect((await request.get("/verify/not-a-token!")).status()).toBe(404);
});

for (const colorScheme of ["light", "dark"] as const) {
  test.describe(`${colorScheme} theme accessibility`, () => {
    test.use({ colorScheme });
    test("profile with an open verification panel has no WCAG 2.2 AA violations", async ({
      page,
    }, info) => {
      await signIn(page, freshEmail(info), "/profile");
      await page.locator("#add-block").getByLabel("Role or project").fill("Barista");
      await page.locator("#add-block").getByRole("button", { name: "Add milestone" }).click();
      await page
        .locator(".block-card", { hasText: "Barista" })
        .getByText("Verify this milestone")
        .click();
      expect(await audit(page)).toEqual([]);
    });
  });
}
