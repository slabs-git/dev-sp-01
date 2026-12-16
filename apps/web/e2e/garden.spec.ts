import { expect, test, type Page } from "@playwright/test";
import { audit, signIn } from "./helpers";
import { plantGarden } from "./garden-seed";

// The skills garden on the employer home. A company of its own, so other specs' boards and counts
// stay as they are.

const unique = () => `${Date.now().toString(36)}${Math.floor(Math.random() * 1e6).toString(36)}`;

async function openGarden(page: Page, owner: string, companyId: string) {
  await signIn(page, owner, `/employers/dashboard?company=${companyId}`);
  await expect(page.getByRole("heading", { name: "Skills garden" })).toBeVisible();
}

test("the skills garden opens a person's skills, a bed's coverage, and lights a shared skill", async ({
  page,
}) => {
  const { companyId, owner } = await plantGarden(unique(), [
    {
      name: "Ana Ruiz",
      skills: "SQL, Forecasting, Python",
      outcome: "Cut overtime 18%",
      role: 0,
      stage: "interviewing",
    },
    { name: "Bo Chen", skills: "SQL, Tableau", role: 0 },
    { name: "Cleo Park", skills: "Coaching, Zendesk, SQL", outcome: "CSAT up 9 points", role: 1 },
  ]);
  await openGarden(page, owner, companyId);
  const panel = page.locator(".garden-panel");
  await expect(page.locator("canvas.garden-canvas")).toBeVisible();
  expect(await audit(page)).toEqual([]);

  // A person: their leaves by proof, and the must-have they don't list yet.
  await panel.getByRole("button", { name: /Ana Ruiz/ }).click();
  await expect(panel.getByRole("heading", { name: "Ana Ruiz", level: 3 })).toBeVisible();
  await expect(panel.getByText("2 of 3 must-haves, 2 with proof")).toBeVisible();
  await expect(panel.locator(".is-gap")).toHaveText("Excel");
  await expect(panel.getByText("Growing", { exact: true })).toBeVisible();

  // A bed: how many people cover each must-have.
  await panel.getByRole("button", { name: "← Whole garden" }).click();
  await panel.getByRole("button", { name: "Workforce planner" }).click();
  await expect(panel.getByText("Must-haves across the bed")).toBeVisible();
  await expect(panel.locator(".garden-cover li").first()).toContainText("2 of 2, 1 with proof");

  // A skill shared across beds.
  await panel.getByRole("button", { name: "← Whole garden" }).click();
  await panel.getByRole("button", { name: /^SQL/ }).click();
  await expect(panel.getByRole("status")).toHaveText(
    "3 in the garden have SQL. Their roots are lit.",
  );

  // On to the candidate's own page.
  await panel.getByRole("button", { name: /Cleo Park/ }).click();
  await panel.getByRole("link", { name: "Open Cleo Park’s page" }).click();
  await expect(page.getByRole("heading", { name: /Cleo Park/ }).first()).toBeVisible();
});

test("clicking a plant in the garden opens it", async ({ page }) => {
  const { companyId, owner } = await plantGarden(
    unique(),
    [{ name: "Dev Shah", skills: "SQL, Forecasting, Excel", role: 0, stage: "hired" }],
    1,
  );
  await openGarden(page, owner, companyId);
  const canvas = page.locator("canvas.garden-canvas");
  await canvas.scrollIntoViewIfNeeded();
  const box = (await canvas.boundingBox())!;
  // One plant in one bed sits at the middle of the plot, a little below the canvas middle.
  let opened = false;
  for (const dy of [0, 15, 30, 45, -15]) {
    await page.mouse.click(box.x + box.width / 2, box.y + box.height * 0.56 + dy);
    if (await page.getByRole("heading", { name: "Dev Shah", level: 3 }).isVisible()) {
      opened = true;
      break;
    }
  }
  expect(opened).toBe(true);
  await expect(page.locator(".garden-panel").getByText("In bloom", { exact: true })).toBeVisible();
});
