import { expect, test } from "@playwright/test";
import { audit, freshEmail, signIn } from "./helpers";

/** A one-page PDF with each line placed at [x, y], like a two-column resume export. */
function pdf(lines: [number, number, string][]): Buffer {
  const stream = lines.map(([x, y, t]) => `BT /F1 11 Tf ${x} ${y} Td (${t}) Tj ET`).join("\n");
  const objs = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
  ];
  let out = "%PDF-1.4\n";
  const offsets: number[] = [];
  objs.forEach((o, i) => {
    offsets.push(out.length);
    out += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`;
  out += offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("");
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, "latin1");
}

const RESUME = pdf([
  [72, 740, "Robin Example"],
  [72, 710, "EXPERIENCE"],
  [72, 690, "Senior Data Engineer, Acme Analytics"],
  [420, 690, "Mar 2021 - Present"],
  [
    72,
    674,
    "- Rebuilt the nightly ETL in Python and dbt, run time down from 6 hours to 40 minutes",
  ],
  [72, 658, "Data Analyst, Northwind Traders"],
  [420, 658, "Jun 2018 - Feb 2021"],
  [72, 642, "- Built the weekly revenue report in SQL"],
  [72, 612, "EDUCATION"],
  [72, 592, "B.S. Statistics, University of Colorado"],
  [420, 592, "2014 - 2018"],
  [72, 562, "SKILLS"],
  [72, 546, "Python, SQL, Airflow"],
]);

test("import blocks from a resume: review, fix, add", async ({ page }, info) => {
  await signIn(page, freshEmail(info), "/profile");
  const importCard = page.locator("#import");
  // New profiles see the import open, next to adding a block by hand.
  await expect(importCard.getByLabel("Resume")).toBeVisible();

  // A file we can't read gets a message, not an error page.
  await importCard.getByLabel("Resume").setInputFiles({
    name: "resume.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 0]),
  });
  await importCard.getByRole("button", { name: "Read my resume" }).click();
  await expect(importCard.getByText("Use a PDF, Word (.docx) or plain text file.")).toBeVisible();

  await importCard
    .getByLabel("Resume")
    .setInputFiles({ name: "resume.pdf", mimeType: "application/pdf", buffer: RESUME });
  await importCard.getByRole("button", { name: "Read my resume" }).click();

  const review = page.locator("#import");
  await expect(
    review.getByRole("heading", { name: "Check what we read from your resume" }),
  ).toBeVisible();
  await expect(review.getByLabel("Role or project")).toHaveCount(3);
  await expect(review.getByLabel("Role or project").first()).toHaveValue("Senior Data Engineer");
  await expect(review.getByLabel("Company or context").first()).toHaveValue("Acme Analytics");
  await expect(review.getByLabel("Started").first()).toHaveValue("2021-03");
  await expect(review.getByLabel("Skills used").first()).toHaveValue("dbt, ETL, Python");
  await expect(review.getByText("Also listed on your resume: Airflow.")).toBeVisible();
  expect(await audit(page)).toEqual([]);

  // A bad date is caught on the block it belongs to, and nothing is saved.
  await review.getByLabel("Ended").nth(1).fill("2017-01");
  await review.getByRole("button", { name: "Add milestones" }).click();
  await expect(review.getByText("The end date is before the start date")).toBeVisible();
  await review.getByLabel("Ended").nth(1).fill("2021-02");

  // Leave out the education block, then add the rest.
  await review.getByLabel(/Add B\.S\. Statistics/).uncheck();
  await review.getByRole("button", { name: "Add milestones" }).click();
  await expect(page.getByRole("status").first()).toHaveText(
    "Milestones added from your resume. Verify them to strengthen your card.",
  );
  const blocks = page.locator("#blocks .block-list > li");
  await expect(blocks).toHaveCount(2);
  await expect(blocks.first().getByRole("heading")).toHaveText("Senior Data Engineer");
  await expect(blocks.first()).toContainText("Acme Analytics");
  await expect(blocks.first()).toContainText("Rebuilt the nightly ETL");

  // Importing the same resume again offers only what's new.
  await page.locator("#import summary").click();
  await page
    .locator("#import")
    .getByLabel("Resume")
    .setInputFiles({ name: "resume.pdf", mimeType: "application/pdf", buffer: RESUME });
  await page.locator("#import").getByRole("button", { name: "Read my resume" }).click();
  await expect(page.locator("#import").getByText("Already on your profile")).toHaveCount(2);
  await expect(page.locator("#import").getByLabel(/Add Senior Data Engineer/)).not.toBeChecked();
  await expect(page.locator("#import").getByLabel(/Add B\.S\. Statistics/)).toBeChecked();
});
