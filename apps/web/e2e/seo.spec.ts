import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

// Runs against the demo dataset: every landing page has fewer than 3 jobs, so all are thin.
const WCAG = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

test("robots.txt allows crawling and points at the sitemap", async ({ request }) => {
  const body = await (await request.get("/robots.txt")).text();
  expect(body).toContain("Allow: /");
  expect(body).toContain("Disallow: /admin");
  expect(body).toMatch(/Sitemap: .+\/sitemap\.xml/);
});

test("the sitemap lists open jobs and companies, never closed jobs or thin landing pages", async ({
  request,
}) => {
  const res = await request.get("/sitemap.xml");
  expect(res.headers()["content-type"]).toContain("xml");
  const xml = await res.text();
  const jobUrls = xml.match(/\/jobs\/[0-9a-f-]{36}\/[a-z0-9-]+/g) ?? [];
  expect(jobUrls).toHaveLength(14);
  expect(xml).toContain("/companies/fernwood.example");
  expect(xml).not.toContain("closed-role-example");
  expect(xml).not.toContain("/browse/");
});

test("a thin landing page renders but is not indexed", async ({ page }) => {
  await page.goto("/browse/backend-engineer-jobs");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Backend engineer jobs");
  await expect(page.locator(".job-card-title")).toHaveText(["Senior Backend Engineer"]);
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
    "href",
    /\/browse\/backend-engineer-jobs$/,
  );
});

test("landing pages match titles, not descriptions", async ({ page }) => {
  // "Kafka" is only in the backend job's description; the data-engineer page must not pick it up.
  await page.goto("/browse/data-engineer-jobs");
  await expect(page.locator(".job-card-title")).toHaveText(["Senior Data Engineer"]);
});

test("unknown landing pages are 404s", async ({ page }) => {
  expect((await page.goto("/browse/underwater-basket-weaving-jobs"))?.status()).toBe(404);
});

test("pages carry Open Graph tags and a share image", async ({ page, request }) => {
  await page.goto("/");
  await expect(page.locator('meta[property="og:site_name"]')).toHaveAttribute(
    "content",
    "samepath",
  );
  const image = await page.locator('meta[property="og:image"]').getAttribute("content");
  expect(image).toContain("/opengraph-image");
  await expect(page.locator('meta[name="twitter:card"]')).toHaveAttribute(
    "content",
    "summary_large_image",
  );
  const png = await request.get(new URL(image!).pathname + new URL(image!).search);
  expect(png.headers()["content-type"]).toBe("image/png");
});

for (const colorScheme of ["light", "dark"] as const) {
  test.describe(`${colorScheme} theme accessibility`, () => {
    test.use({ colorScheme });
    for (const path of ["/browse", "/browse/backend-engineer-jobs"]) {
      test(`${path} has no WCAG 2.2 AA violations`, async ({ page }) => {
        await page.goto(path);
        expect((await new AxeBuilder({ page }).withTags(WCAG).analyze()).violations).toEqual([]);
      });
    }
  });
}
