import { expect, test, type Page } from "@playwright/test";
import { audit, signIn } from "./helpers";

const unique = () => `${Date.now()}${Math.floor(Math.random() * 1e6)}`;

const DESCRIPTION = [
  "Our claims team is growing with demand, and we need someone to process auto claims end to end.",
  "",
  "- Review and settle claims within service levels",
  "- Work with adjusters and customers on complex cases",
  "",
  "You’ll join a team of twelve with a clear playbook and a manager who coaches weekly.",
].join("\n");

/** A fresh company with one team, managed by its owner. */
async function companyWithTeam(page: Page): Promise<string> {
  const id = unique();
  await signIn(page, `owner@plan-${id}.example`, "/employers/claim");
  await page.getByLabel("Company name").fill(`Plan Co ${id}`);
  await page.getByRole("button", { name: "Create and claim" }).click();
  await expect(page.getByRole("status")).toContainText("You now manage");
  await page
    .getByRole("navigation", { name: "Employer" })
    .getByRole("link", { name: "Needs" })
    .click();
  await expect(page.getByRole("heading", { name: "Start with your teams" })).toBeVisible();
  await page.getByRole("link", { name: "Set up teams" }).click();
  const add = page.locator("#add");
  await add.getByLabel("Name").fill("Claims");
  await add.getByLabel("Cost center").fill("CC-200");
  await add.getByLabel("Headcount today").fill("4");
  await add.getByLabel("Manager").selectOption({ index: 1 });
  await add.getByRole("button", { name: "Add team" }).click();
  await expect(page.getByRole("status")).toHaveText("Team added.");
  await expect(page.locator(".plan-team")).toContainText("CC-200");
  return id;
}

test("a need goes from manager to funded, vetted and published as a role", async ({ page }) => {
  await companyWithTeam(page);
  await page
    .getByRole("navigation", { name: "Employer" })
    .getByRole("link", { name: "Needs" })
    .click();
  await page.getByRole("link", { name: "State a need" }).click();
  await page.getByLabel("Role family").fill("Claims");
  await page.getByLabel("Role title").fill("Claims Processor");
  await page.getByLabel("Skills").fill("Claims handling, Excel");
  await page.getByLabel("FTE").fill("2");
  await page.getByLabel("Needed by").fill("2027-03-01");
  await page.getByLabel("Location").fill("Austin, TX");
  await page.getByLabel("Minimum").fill("52000");
  await page.getByLabel("Maximum").fill("61000");
  await page.getByRole("button", { name: "Save need" }).click();

  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Claims Processor");
  await expect(page.locator(".need-head")).toContainText("Confirmed by manager");
  await expect(page.getByText("Fewer than 10")).toBeVisible();
  await audit(page);

  await page.getByRole("button", { name: "Fund need" }).click();
  await expect(page.getByRole("status")).toHaveText("Funded. A recruiter vets it next.");
  await page.getByRole("button", { name: "Vet for recruiting" }).click();
  await expect(page.getByRole("status")).toHaveText("Vetted. It’s ready to publish as a role.");

  await page.getByRole("link", { name: "Publish as a role" }).click();
  await expect(page.getByLabel("Job title")).toHaveValue("Claims Processor");
  await expect(page.getByLabel("Minimum")).toHaveValue("52000");
  await page.getByLabel("Description").fill(DESCRIPTION);
  await page.getByRole("radio", { name: /On your own site/ }).check();
  await page.getByLabel("Where people apply").fill("https://plan.example/apply");
  await page.getByRole("button", { name: "Submit for review" }).click();

  await expect(page.getByRole("status")).toContainText("The role is linked");
  await expect(page.locator(".need-head")).toContainText("In recruiting");
  await expect(page.locator(".need-roles")).toContainText("Claims Processor");
  const history = page.locator(".need-history");
  for (const step of ["Stated the need", "Funded", "Vetted for recruiting", "Opened a role"])
    await expect(history).toContainText(step);

  // The role page links back to the need.
  await page.locator(".need-roles").getByRole("link", { name: "Claims Processor" }).click();
  await expect(page.getByRole("link", { name: "Claims Processor", exact: true })).toBeVisible();
  await expect(page.locator(".control-meta")).toContainText("For the need");
});

test("finance imports a budget; a forecast proposes a need; analytics adds it up", async ({
  page,
}) => {
  await companyWithTeam(page);
  await page
    .getByRole("navigation", { name: "Employer" })
    .getByRole("link", { name: "Budget" })
    .click();
  await page
    .getByLabel("Or paste rows")
    .fill("team,month,funded_fte,cost_per_fte\nCC-200,2027-01,6,78000\nLegal,2027-01,1,90000");
  await page.getByRole("button", { name: "Import" }).click();
  await expect(page.getByRole("status")).toHaveText("Imported 1 budget line.");
  await expect(page.locator(".plan-problems")).toContainText("No team called “Legal”");
  await audit(page);

  await page
    .getByRole("navigation", { name: "Employer" })
    .getByRole("link", { name: "Forecasts" })
    .click();
  await page.getByRole("link", { name: "New forecast" }).click();
  await page.getByLabel("Forecast name").fill("Auto claims");
  await page.getByLabel("Role family doing the work").fill("Claims Processor");
  await page.getByLabel("Hours per unit").fill("0.5");
  await page.getByLabel("Shrinkage %").fill("25");
  await page.getByLabel("Volume by month").fill("2027-01, 1200\n2027-02, 1500");
  await page.getByRole("button", { name: "Create forecast" }).click();
  await expect(page.getByRole("status")).toHaveText("Forecast saved.");
  // 1,500 claims x 0.5 h / (160 h x 75%) = 6.25 FTE against 4 on the team.
  await expect(page.locator(".plan-table")).toContainText("6.25");
  await audit(page);
  await page.getByRole("button", { name: "Propose a need for the gap" }).click();
  await expect(page.locator(".need-head")).toContainText("Proposed");
  await expect(page.locator(".need-reason")).toContainText("Auto claims");
  await page.getByRole("button", { name: "Confirm need" }).click();
  await expect(page.getByRole("status")).toHaveText("Confirmed. Finance funds it next.");

  await page
    .getByRole("navigation", { name: "Employer" })
    .getByRole("link", { name: "Analytics" })
    .click();
  await expect(page.getByRole("heading", { name: "Hiring analytics" })).toBeVisible();
  await expect(page.locator("#unf-h")).toContainText("1");
  const download = page.waitForEvent("download");
  await page.getByRole("link", { name: "Export CSV by cost center" }).click();
  expect((await download).suggestedFilename()).toMatch(/^hiring-need-\d{4}-\d{2}\.csv$/);
  await audit(page);
});
