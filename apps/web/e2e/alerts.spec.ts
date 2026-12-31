import { expect, test, type Page } from "@playwright/test";
import { unsubscribeSignature } from "@samepath/members";
import { E2E_SECRET } from "../playwright.config";
import { freshEmail, signIn, audit } from "./helpers";

/** Sign in, save a daily alert for "engineer", and return the saved search's id. */
async function savedSearchId(page: Page, info: Parameters<typeof freshEmail>[0]): Promise<string> {
  await signIn(page, freshEmail(info), "/jobs?q=engineer");
  await page.getByLabel("Email me new jobs for this search").selectOption("daily");
  await page.getByRole("button", { name: "Save search" }).click();
  await expect(page.locator(".saved-search").first()).toContainText("Emails daily");
  return await page.locator('.saved-search input[name="id"]').first().inputValue();
}

test("an emailed unsubscribe link asks first, then turns the alert off", async ({ page }, info) => {
  const id = await savedSearchId(page, info);
  await page.goto(`/alerts/unsubscribe?id=${id}&sig=${unsubscribeSignature(id, E2E_SECRET)}`);
  await expect(page.getByRole("heading", { name: "Turn off these alerts?" })).toBeVisible();
  // Opening the link alone changes nothing (mail scanners open links).
  await page.goto("/saved?tab=searches");
  await expect(page.locator(".saved-search").first()).toContainText("Emails daily");

  await page.goto(`/alerts/unsubscribe?id=${id}&sig=${unsubscribeSignature(id, E2E_SECRET)}`);
  await page.getByRole("button", { name: "Turn off alerts" }).click();
  await expect(page.getByRole("heading", { name: "Alerts turned off" })).toBeVisible();
  await page.getByRole("link", { name: "Manage your saved searches" }).click();
  await expect(page.locator(".saved-search").first()).toContainText("Alerts off");
});

test("a tampered link is refused", async ({ page }, info) => {
  const id = await savedSearchId(page, info);
  await page.goto(`/alerts/unsubscribe?id=${id}&sig=${"x".repeat(32)}`);
  await expect(page.getByRole("heading", { name: "This link doesn’t work" })).toBeVisible();
  const res = await page.request.post(`/api/alerts/unsubscribe?id=${id}&sig=nope`);
  expect(res.status()).toBe(400);
});

test("mail apps can unsubscribe in one click", async ({ page }, info) => {
  const id = await savedSearchId(page, info);
  const res = await page.request.post(
    `/api/alerts/unsubscribe?id=${id}&sig=${unsubscribeSignature(id, E2E_SECRET)}`,
    {
      form: { "List-Unsubscribe": "One-Click" },
    },
  );
  expect(res.status()).toBe(200);
  await page.goto("/saved?tab=searches");
  await expect(page.locator(".saved-search").first()).toContainText("Alerts off");
});

for (const colorScheme of ["light", "dark"] as const) {
  test(`unsubscribe pages have no WCAG 2.2 AA violations (${colorScheme})`, async ({
    page,
  }, info) => {
    await page.emulateMedia({ colorScheme });
    const id = await savedSearchId(page, info);
    for (const path of [
      `/alerts/unsubscribe?id=${id}&sig=${unsubscribeSignature(id, E2E_SECRET)}`,
      "/alerts/unsubscribe?status=done",
      "/alerts/unsubscribe?id=x&sig=y",
    ]) {
      await page.goto(path);
      expect(await audit(page), path).toEqual([]);
    }
  });
}

test("a company page saves alerts for that company's new roles", async ({ page }, info) => {
  await page.goto("/companies");
  const href = await page.locator(".directory-card a").first().getAttribute("href");
  expect(href).toBeTruthy();
  await signIn(page, freshEmail(info), href!);
  const name = (await page.getByRole("heading", { level: 1 }).textContent())!.trim();
  const form = page.getByRole("form", { name: `Get alerts for ${name}` });
  await expect(form.getByLabel(`Email me new ${name} jobs`)).toHaveValue("weekly");
  expect(await audit(page)).toEqual([]);
  await form.getByRole("button", { name: "Save search" }).click();
  await expect(page).toHaveURL(/\/saved\?tab=searches&saved=new/);
  await expect(page.locator(".saved-search").first()).toContainText("Emails weekly");
  // The saved search is the company's roles.
  const domain = href!.split("/").pop()!;
  await expect(page.locator(".saved-search").first().locator("a").first()).toHaveAttribute(
    "href",
    new RegExp(`company=${domain.replace(/\./g, "\\.")}`),
  );
});

test("saved searches say how many jobs they find, and how many are new", async ({ page }, info) => {
  await savedSearchId(page, info);
  const row = page.locator(".saved-search").first();
  const meta = row.locator(".saved-search-meta");
  await expect(meta).toContainText(/^\d[\d,]* open jobs · \d[\d,]* new this week/);
  await expect(meta).toContainText(/ · Emails daily$/);
  const fresh = row.getByRole("link", { name: /new this week for/ });
  await expect(fresh).toHaveAttribute("href", "/jobs?q=engineer&posted=7&sort=newest");
  expect(await audit(page)).toEqual([]);
  await fresh.click();
  await expect(page).toHaveURL(/\/jobs\?q=engineer&posted=7&sort=newest/);
  await expect(page.locator(".job-card").first()).toBeVisible();
});

test("saved searches can be sorted by most new this week", async ({ page }, info) => {
  await savedSearchId(page, info);
  // A second, narrower search, saved later: it comes first in the default order.
  await page.goto("/jobs?q=designer");
  await page.getByRole("button", { name: "Save search" }).click();
  const rows = page.locator(".saved-search-main > a");
  await expect(rows).toHaveCount(2);
  await expect(rows.first()).toContainText("designer");

  const sort = page.getByRole("navigation", { name: "Sort saved searches" });
  await expect(sort.getByRole("link", { name: "Newest saved" })).toHaveAttribute(
    "aria-current",
    "true",
  );
  await sort.getByRole("link", { name: "Most new this week" }).click();
  await expect(page).toHaveURL(/\/saved\?tab=searches&sort=new$/);
  await expect(rows.first()).toContainText("engineer");
  expect(await audit(page)).toEqual([]);

  // Changing a search's alerts keeps the order.
  const engineer = page.locator(".saved-search").first();
  await engineer.getByRole("combobox").selectOption("weekly");
  await engineer.getByRole("button", { name: "Update" }).click();
  await expect(page).toHaveURL(/sort=new/);
  await expect(rows.first()).toContainText("engineer");
});
