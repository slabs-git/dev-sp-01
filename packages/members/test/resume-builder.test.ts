import { users } from "@samepath/db";
import { createTestDb } from "@samepath/db/testing";
import { afterAll, describe, expect, it } from "vitest";
import {
  buildResume,
  EMPTY_RESUME_SETTINGS,
  fillResumeSettings,
  getResumeSettings,
  getTailoredResume,
  parseResume,
  resumeFileName,
  resumePdf,
  resumeToText,
  saveResumeSettings,
  type ProfileBlock,
} from "../src/index.js";

const block = (b: Partial<ProfileBlock> & Pick<ProfileBlock, "id" | "title">): ProfileBlock => ({
  type: "experience",
  org: null,
  start: null,
  end: null,
  outcomes: [],
  skills: [],
  verified: { domains: [], vouches: [] },
  ...b,
});

const BLOCKS: ProfileBlock[] = [
  block({
    id: "11111111-1111-4111-8111-111111111111",
    title: "Data Analyst",
    org: "Northwind",
    start: "2018-06",
    end: "2021-02",
    outcomes: ["Ran the weekly revenue report", "Built forecasts in Python"],
    skills: ["Python", "SQL"],
  }),
  block({
    id: "22222222-2222-4222-8222-222222222222",
    title: "Senior Data Engineer",
    org: "Acme",
    start: "2021-03",
    outcomes: ["Mentored three engineers", "Rebuilt the ETL in dbt and Airflow"],
    skills: ["dbt", "Airflow"],
  }),
  block({
    id: "33333333-3333-4333-8333-333333333333",
    type: "project",
    title: "Trail map",
    outcomes: ["Next.js app with 2,000 users"],
    skills: ["Next.js"],
  }),
  block({
    id: "44444444-4444-4444-8444-444444444444",
    type: "project",
    title: "Pipeline linter",
    outcomes: ["Lints dbt projects"],
    skills: ["dbt"],
  }),
  block({
    id: "55555555-5555-4555-8555-555555555555",
    type: "break",
    title: "Caregiving",
    start: "2017-01",
    end: "2018-05",
  }),
];

const base = {
  name: "Jordan Rivera",
  headline: "Data engineer",
  settings: { ...EMPTY_RESUME_SETTINGS, email: "j@example.com", links: ["github.com/jr"] },
  blocks: BLOCKS,
};

describe("resume builder", () => {
  it("puts work newest first with the break in place, then projects", () => {
    const { doc, report } = buildResume(base);
    expect(report).toBeNull();
    expect(doc.contact).toEqual(["j@example.com", "github.com/jr"]);
    expect(doc.sections.map((s) => s.title)).toEqual(["Experience", "Projects"]);
    expect(doc.sections[0]!.items.map((i) => i.title)).toEqual([
      "Senior Data Engineer",
      "Data Analyst",
      "Career break: Caregiving",
    ]);
    expect(doc.sections[0]!.items[0]!.dates).toBe("Mar 2021 – Present");
  });

  it("leaves hidden Milestones off", () => {
    const { doc } = buildResume({
      ...base,
      settings: { ...base.settings, hiddenBlockIds: ["55555555-5555-4555-8555-555555555555"] },
    });
    expect(doc.sections[0]!.items).toHaveLength(2);
  });

  it("tailors: matching bullets and projects first, work kept in date order", () => {
    const { doc, report } = buildResume({
      ...base,
      hidden: new Set(["33333333-3333-4333-8333-333333333333"]),
      wanted: ["airflow", "dbt", "next.js", "kubernetes"],
    });
    const work = doc.sections[0]!.items;
    expect(work[0]!.title).toBe("Senior Data Engineer");
    expect(work[0]!.bullets[0]).toBe("Rebuilt the ETL in dbt and Airflow");
    expect(doc.sections[1]!.items.map((i) => i.title)).toEqual(["Pipeline linter"]);
    expect(doc.skills.slice(0, 2).sort()).toEqual(["Airflow", "dbt"]);
    expect(report?.covered.sort()).toEqual(["Airflow", "dbt"]);
    expect(report?.hidden).toEqual(["Next.js"]);
    expect(report?.missing).toEqual(["Kubernetes"]);
  });

  it("writes plain text and a real PDF", async () => {
    const { doc } = buildResume({ ...base, name: "Zoë Łukasz" });
    const text = resumeToText(doc);
    expect(text).toContain("EXPERIENCE");
    expect(text).toContain("- Mentored three engineers");
    const pdf = await resumePdf(doc);
    expect(Buffer.from(pdf.subarray(0, 5)).toString()).toBe("%PDF-");
    expect(resumeFileName(doc, "pdf")).toBe("Zoe-Lukasz-resume.pdf");
  });
});

describe("resume import details", () => {
  it("reads contact, links, summary, languages and what it skipped", () => {
    const d = parseResume(`Jordan Rivera
jordan@example.com · (555) 010-2000 · linkedin.com/in/jrivera · https://github.com/jrivera

SUMMARY
Data engineer who likes boring,
reliable pipelines.

EXPERIENCE
Data Analyst | Northwind | Jun 2018 - Feb 2021
- Built reports in SQL

AWARDS
Employee of the year

LANGUAGES
English (native); Spanish (fluent)
`);
    expect(d.details).toEqual({
      name: "Jordan Rivera",
      email: "jordan@example.com",
      phone: "(555) 010-2000",
      links: ["linkedin.com/in/jrivera", "github.com/jrivera"],
      summary: "Data engineer who likes boring, reliable pipelines.",
      languages: "English (native), Spanish (fluent)",
    });
    expect(d.skipped).toEqual(["AWARDS"]);
  });
});

const url = process.env.DATABASE_URL;
const testDb = url ? await createTestDb("members_resume_builder") : undefined;
afterAll(() => testDb?.close());

describe.skipIf(!testDb)("resume settings", () => {
  it("saves settings and fills only the empty fields", async () => {
    const db = testDb!.db;
    const [u] = await db
      .insert(users)
      .values({ email: `rb-${crypto.randomUUID()}@example.com` })
      .returning();
    const userId = u!.id;
    expect(await getResumeSettings(db, userId)).toEqual(EMPTY_RESUME_SETTINGS);
    await saveResumeSettings(db, userId, { summary: "Mine", links: "a.dev\n\na.dev\nb.io" });
    await fillResumeSettings(db, userId, { summary: "Theirs", email: "x@y.z" });
    const s = await getResumeSettings(db, userId);
    expect(s.summary).toBe("Mine");
    expect(s.email).toBe("x@y.z");
    expect(s.links).toEqual(["a.dev", "b.io"]);
    await expect(
      saveResumeSettings(db, userId, { links: ["1", "2", "3", "4", "5"] }),
    ).rejects.toThrow();
    expect(await getTailoredResume(db, userId, "not-a-uuid")).toBeNull();
  });
});
