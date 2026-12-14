import { users } from "@samepath/db";
import { createTestDb } from "@samepath/db/testing";
import { sql } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { addBlock, getProfile, importBlocks, parseResume } from "../src/index.js";

const url = process.env.DATABASE_URL;
if (!url && process.env.CI) throw new Error("DATABASE_URL must be set in CI");
const testDb = url ? await createTestDb("members_resume") : undefined;
afterAll(() => testDb?.close());

const CLASSIC = `Jordan Rivera
jordan@example.com · (555) 010-2000 · Denver, CO

SUMMARY
Data engineer who likes boring, reliable pipelines.

EXPERIENCE
Senior Data Engineer, Acme Analytics — Denver, CO        Mar 2021 – Present
• Rebuilt the nightly ETL in Python and dbt, cutting run time from 6 hours to 40 minutes
• Moved 1,400 dashboards from Redshift to BigQuery
  with no downtime for analysts
• Mentored three junior engineers

Data Analyst | Northwind Traders | Jun 2018 - Feb 2021
- Built the weekly revenue report in SQL and Tableau
- Ran A/B testing for the pricing page, lifting conversion 12%

EDUCATION
B.S. Statistics, University of Colorado Boulder    2014 – 2018

PROJECTS
Trailhead
• A Next.js app that maps hiking trails, 2,000 monthly users

SKILLS
Python, SQL, dbt, Airflow, Kubernetes, Tableau
`;

describe("resume import parsing", () => {
  it("reads a classic one-column resume", () => {
    const d = parseResume(CLASSIC);
    expect(d.blocks).toEqual([
      {
        type: "experience",
        title: "Senior Data Engineer",
        org: "Acme Analytics",
        start: "2021-03",
        end: "",
        outcomes: [
          "Rebuilt the nightly ETL in Python and dbt, cutting run time from 6 hours to 40 minutes",
          "Moved 1,400 dashboards from Redshift to BigQuery with no downtime for analysts",
          "Mentored three junior engineers",
        ],
        skills: ["BigQuery", "dbt", "ETL", "Python", "Redshift"],
      },
      {
        type: "experience",
        title: "Data Analyst",
        org: "Northwind Traders",
        start: "2018-06",
        end: "2021-02",
        outcomes: [
          "Built the weekly revenue report in SQL and Tableau",
          "Ran A/B testing for the pricing page, lifting conversion 12%",
        ],
        skills: ["A/B testing", "SQL", "Tableau"],
      },
      {
        type: "education",
        title: "B.S. Statistics",
        org: "University of Colorado Boulder",
        start: "2014-01",
        end: "2018-12",
        outcomes: [],
        skills: ["Statistics"],
      },
      {
        type: "project",
        title: "Trailhead",
        org: "",
        start: "",
        end: "",
        outcomes: ["A Next.js app that maps hiking trails, 2,000 monthly users"],
        skills: ["Next.js"],
      },
    ]);
    expect(d.otherSkills).toEqual(["Airflow", "Kubernetes"]);
  });
});

describe("resume layouts", () => {
  it("reads title and company on separate lines, with dates on the company line", () => {
    const d = parseResume(`Work Experience
Product Designer
Globex Inc.   San Francisco, CA   January 2022 to Present
- Redesigned onboarding in Figma; activation up 18%

Design Intern
Initech   06/2021 - 08/2021
- Ran 12 usability tests
`);
    expect(d.blocks.map((b) => [b.title, b.org, b.start, b.end])).toEqual([
      ["Product Designer", "Globex Inc.", "2022-01", ""],
      ["Design Intern", "Initech", "2021-06", "2021-08"],
    ]);
    expect(d.blocks[0]?.skills).toEqual(["Figma"]);
  });

  it("reads 'Title at Company' with the dates on their own line", () => {
    const d = parseResume(`EXPERIENCE
Software Engineer at Hooli
Sep 2019 – Dec 2020
• Shipped the iOS app in Swift
`);
    expect(d.blocks).toMatchObject([
      { title: "Software Engineer", org: "Hooli", start: "2019-09", end: "2020-12" },
    ]);
  });

  it("puts the company first when the title comes second", () => {
    const d = parseResume(`Experience
Umbrella Corp — Operations Manager — 2015 – 2019
Ran a team of 14
`);
    expect(d.blocks).toMatchObject([
      {
        title: "Operations Manager",
        org: "Umbrella Corp",
        start: "2015-01",
        end: "2019-12",
        outcomes: ["Ran a team of 14"],
      },
    ]);
  });

  it("reads volunteering and learning with a single date", () => {
    const d = parseResume(`Volunteering
Mentor, Code Club    2020 - 2023
Certifications
AWS Certified Solutions Architect, Amazon Web Services   May 2022
`);
    expect(d.blocks).toMatchObject([
      { type: "volunteer", title: "Mentor", org: "Code Club", start: "2020-01", end: "2023-12" },
      { type: "certification", title: "AWS Certified Solutions Architect", start: "2022-05" },
    ]);
  });

  it("treats text with no headings as work history", () => {
    const d = parseResume(`Line Cook, Blue Door Bistro, 2017 - 2020
• Prepped for 200 covers a night
`);
    expect(d.blocks.map((b) => [b.title, b.org])).toEqual([["Line Cook", "Blue Door Bistro"]]);
  });

  it("skips the contact block and sections that aren't blocks", () => {
    const d = parseResume(`Sam Lee
Brooklyn, NY 2019 - 2020
Experience
Barista, Blue Bottle   2019 - 2020
Interests
Climbing league, 2019 – 2020
`);
    expect(d.blocks.map((b) => b.title)).toEqual(["Barista"]);
  });

  it("ignores dates inside bullet points and keeps at most five outcomes", () => {
    const d = parseResume(`Experience
Account Executive, Soylent Co   2016 - 2018
• Closed $2M in 2017
• One
• Two
• Three
• Four
• Five
`);
    expect(d.blocks).toHaveLength(1);
    expect(d.blocks[0]?.outcomes).toEqual(["Closed $2M in 2017", "One", "Two", "Three", "Four"]);
  });

  it("drops an end date that comes before the start and clips long text", () => {
    const long = "word ".repeat(80).trim();
    const d = parseResume(`Experience
Engineer, Acme   2020 - 2019
• ${long}
`);
    expect(d.blocks[0]?.end).toBe("");
    expect(d.blocks[0]?.outcomes[0]?.length).toBeLessThanOrEqual(240);
    expect(d.blocks[0]?.outcomes[0]?.endsWith("…")).toBe(true);
  });

  it("returns nothing for text that isn't a resume", () => {
    expect(parseResume("").blocks).toEqual([]);
  });
});

describe.skipIf(!testDb)("saving imported blocks", () => {
  const db = testDb!.db;
  let userId: string;
  beforeEach(async () => {
    await db.execute(sql`truncate users, skills cascade`);
    const [u] = await db.insert(users).values({ email: "jo@example.com" }).returning();
    userId = u!.id;
  });

  it("adds the kept drafts in order, with their skills", async () => {
    const { blocks } = parseResume(CLASSIC);
    const r = await importBlocks(db, userId, blocks);
    expect(r).toEqual({ ok: true, added: 4, skipped: 0 });
    const p = await getProfile(db, userId);
    expect(p.blocks.map((b) => [b.type, b.title, b.org, b.start, b.end])).toEqual([
      ["experience", "Senior Data Engineer", "Acme Analytics", "2021-03", null],
      ["experience", "Data Analyst", "Northwind Traders", "2018-06", "2021-02"],
      ["education", "B.S. Statistics", "University of Colorado Boulder", "2014-01", "2018-12"],
      ["project", "Trailhead", null, null, null],
    ]);
    expect(p.blocks[0]?.skills).toEqual(["BigQuery", "dbt", "ETL", "Python", "Redshift"]);
  });

  it("skips blocks the profile already has", async () => {
    await addBlock(db, userId, { title: "data analyst", org: "Northwind traders" });
    const r = await importBlocks(db, userId, parseResume(CLASSIC).blocks);
    expect(r).toEqual({ ok: true, added: 3, skipped: 1 });
    expect((await getProfile(db, userId)).blocks).toHaveLength(4);
  });

  it("saves nothing when one draft is invalid, and says which", async () => {
    const r = await importBlocks(db, userId, [
      { title: "Fine" },
      { title: "Bad dates", start: "2020-05", end: "2019-01" },
    ]);
    expect(r).toEqual({
      ok: false,
      index: 1,
      field: "end",
      message: "The end date is before the start date",
    });
    expect((await getProfile(db, userId)).blocks).toHaveLength(0);
  });
});
