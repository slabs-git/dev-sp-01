import { audit } from "./helpers";
import { expect, test } from "@playwright/test";

const PAGES = ["/", "/employers"];

for (const colorScheme of ["light", "dark"] as const) {
  test.describe(`${colorScheme} theme`, () => {
    test.use({ colorScheme });
    for (const path of PAGES) {
      test(`${path} has no WCAG 2.2 AA violations`, async ({ page }) => {
        await page.goto(path);
        expect(await audit(page)).toEqual([]);
      });
    }
  });
}

test("home page states the promise, and its search goes to /jobs", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toContainText(
    "Show what you can do. Find where it fits.",
  );
  await expect(page.getByRole("complementary").getByText("Skills in demand")).toBeVisible();
  await page.getByLabel("Role or skill").fill("backend");
  await page.getByLabel("Location").fill("Remote");
  await page.getByRole("button", { name: "Search jobs" }).click();
  await expect(page).toHaveURL(/\/jobs\?q=backend&l=Remote/);
});

test("skip link is the first stop and moves focus to main", async ({ page }) => {
  await page.goto("/");
  await page.keyboard.press("Tab");
  const skip = page.getByRole("link", { name: "Skip to content" });
  await expect(skip).toBeFocused();
  await skip.press("Enter");
  await expect(page).toHaveURL(/#main$/);
});

test("header navigation reaches every section", async ({ page }) => {
  await page.goto("/");
  const nav = page.getByRole("navigation", { name: "Main" });
  await nav.getByRole("link", { name: "For employers" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Hire from a board");
  await nav.getByRole("link", { name: "Jobs" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("All jobs");
});

test("security headers are set", async ({ request }) => {
  const res = await request.get("/");
  const h = res.headers();
  expect(h["content-security-policy"]).toContain("frame-ancestors 'none'");
  // Chrome checks form-action on the redirect to each sign-in provider and to Stripe checkout.
  const formAction = /form-action ([^;]*)/.exec(h["content-security-policy"] ?? "")?.[1] ?? "";
  for (const host of [
    "https://accounts.google.com",
    "https://www.linkedin.com",
    "https://x.com",
    "https://checkout.stripe.com",
  ]) {
    expect(formAction.split(" ")).toContain(host);
  }
  expect(h["x-content-type-options"]).toBe("nosniff");
  expect(h["x-powered-by"]).toBeUndefined();
});
