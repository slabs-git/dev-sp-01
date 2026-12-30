import { expect, test } from "@playwright/test";
import { audit, signIn } from "./helpers";
import { seedApplicants } from "./applicants-seed";

const unique = () => `${Date.now().toString(36)}${Math.floor(Math.random() * 1e6).toString(36)}`;

test("all applicants: search, filter, sort, open one and move them on", async ({ page }) => {
  const { companyId, owner } = await seedApplicants(unique(), [
    { name: "Ana Ruiz", skills: "SQL, Forecasting, Excel", outcome: "Cut overtime 18%", role: 0 },
    { name: "Bo Chen", skills: "SQL, Tableau", role: 0, stage: "screening" },
    { name: "Cleo Park", skills: "Coaching, Zendesk", outcome: "CSAT up 9", role: 1 },
    { name: "Dev Shah", skills: "Python, Tableau", role: 2, stage: "interviewing" },
  ]);
  await signIn(page, owner, `/employers/dashboard?company=${companyId}`);
  await page
    .getByRole("navigation", { name: "Employer" })
    .getByRole("link", { name: "Applicants" })
    .click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("All applicants");
  const count = page.locator(".ap-count");
  await expect(count).toContainText("4 of 4 people");
  const list = page.getByRole("list", { name: "Applicants" });
  expect(await audit(page)).toEqual([]);

  // Search reads names, headlines, roles and skills.
  await page.getByLabel("Search", { exact: true }).fill("sql");
  await expect(count).toContainText("2 of 4");
  await page.getByLabel("Search", { exact: true }).fill("");

  // Facets combine, and each option counts what the others leave.
  const skills = page.getByRole("group", { name: "Skills" });
  await skills.getByRole("button", { name: /Every must-have/ }).click();
  await expect(count).toContainText("2 of 4");
  await expect(list.getByRole("button")).toHaveCount(2);
  await page.getByRole("group", { name: "Stage" }).getByRole("button", { name: /^New/ }).click();
  await expect(list.getByRole("button")).toHaveCount(2);
  await page.getByRole("button", { name: "Clear filters" }).click();
  await expect(count).toContainText("4 of 4");

  // Best fit first; sort by name puts Ana first, then Bo.
  await page.getByLabel("Sort by").selectOption("name");
  await expect(list.locator(".ap-name").first()).toHaveText("Ana Ruiz");
  expect(page.url()).toContain("sort=name");

  // Open one: skills by proof, then move them on and come back to the same view.
  await list.getByRole("button", { name: /Ana Ruiz/ }).click();
  const detail = page.getByRole("complementary", { name: /Ana Ruiz/ });
  await expect(detail.getByText("3 of 3 must-haves, 3 with proof")).toBeVisible();
  await detail.getByRole("button", { name: "Move to Screening" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Moved to Screening." })).toBeVisible();
  await expect(
    page.getByRole("complementary", { name: /Ana Ruiz/ }).locator(".ap-pill"),
  ).toHaveText("Screening");
  await expect(page.getByLabel("Sort by")).toHaveValue("name");

  // Arrow keys walk the list.
  await list.getByRole("button", { name: /Ana Ruiz/ }).focus();
  await page.keyboard.press("ArrowDown");
  await expect(page.getByRole("complementary", { name: /Bo Chen/ })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("complementary")).toHaveCount(0);
});

test("? lists the applicants page shortcuts", async ({ page }, info) => {
  const { companyId, owner } = await seedApplicants(unique(), [
    { name: "Eli Moss", skills: "SQL, Excel", role: 0 },
    { name: "Fay Lund", skills: "SQL", role: 0 },
  ]);
  await signIn(page, owner, `/employers/applicants?company=${companyId}`);
  await expect(page.locator(".ap-count")).toContainText("2 of 2 people");
  await page.locator("body").press("?");
  const dialog = page.getByRole("dialog", { name: "Keyboard shortcuts" });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText("Next applicant")).toBeVisible();
  await expect(dialog.getByText("Search applicants")).toBeVisible();
  expect(await audit(page)).toEqual([]);
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();

  // On wide screens the open applicant's panel links to the same list (its key hint is hidden on
  // narrow ones); closing the list keeps the applicant open.
  if (info.project.name.includes("mobile")) return;
  await page
    .getByRole("list", { name: "Applicants" })
    .getByRole("button", { name: /Eli Moss/ })
    .click();
  const detail = page.getByRole("complementary", { name: /Eli Moss/ });
  await detail.getByRole("button", { name: "Keyboard shortcuts" }).click();
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Close" }).click();
  await expect(dialog).toBeHidden();
  await expect(detail).toBeVisible();
});
