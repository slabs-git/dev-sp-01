import { companies, events, jobs, sources, users } from "@samepath/db";
import { createTestDb } from "@samepath/db/testing";
import { sql } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import {
  ApplicationNote,
  ApplicationStage,
  applyClicksToConfirm,
  applicationStages,
  applicationsCsv,
  inApplicationFilter,
  parseApplicationFilter,
  applicationSummary,
  clickedApply,
  followUpDue,
  followUpNote,
  getApplication,
  interviewNote,
  InterviewDay,
  setInterviewDay,
  upcomingInterviews,
  listApplications,
  markApplied,
  MAX_NOTE_LENGTH,
  removeApplication,
  setApplicationNote,
  updateApplication,
} from "../src/index.js";

const url = process.env.DATABASE_URL;
if (!url && process.env.CI) throw new Error("DATABASE_URL must be set in CI");
const testDb = url ? await createTestDb("applications") : undefined;
afterAll(() => testDb?.close());

const NOW = new Date("2026-12-09T12:00:00Z");
const daysAgo = (n: number) => new Date(NOW.getTime() - n * 86_400_000);

describe.skipIf(!testDb)("application tracker", () => {
  const db = testDb!.db;
  let alex: string;
  let sam: string;
  let a: string;
  let b: string;
  let c: string;
  let hidden: string;

  beforeEach(async () => {
    await db.execute(sql`truncate users, companies, sources, jobs cascade`);
    const [x, y] = await db
      .insert(users)
      .values([{ email: "alex@example.com" }, { email: "sam@example.com" }])
      .returning();
    alex = x!.id;
    sam = y!.id;
    const [co] = await db
      .insert(companies)
      .values({ name: "Acme", domain: "acme.example" })
      .returning();
    const [src] = await db
      .insert(sources)
      .values({ kind: "ats", name: "greenhouse:acme", companyId: co!.id })
      .returning();
    const job = (n: number, extra: Partial<typeof jobs.$inferInsert> = {}) => ({
      companyId: co!.id,
      sourceId: src!.id,
      externalId: String(n),
      title: `Job ${n}`,
      normalizedTitle: `job ${n}`,
      descriptionHtml: "",
      descriptionText: "",
      applyUrl: "https://acme.example/apply",
      fingerprint: `fp${n}`,
      ...extra,
    });
    const rows = await db
      .insert(jobs)
      .values([job(1), job(2), job(3), job(4, { hiddenAt: daysAgo(1) })])
      .returning({ id: jobs.id });
    [a, b, c, hidden] = rows.map((r) => r.id) as [string, string, string, string];
  });

  it("marks applied idempotently, keeping the stage, and rejects unknown jobs", async () => {
    expect(await markApplied(db, alex, a)).toBe(true);
    expect(await updateApplication(db, alex, a, { stage: "interviewing" })).toBe(true);
    expect(await markApplied(db, alex, a)).toBe(true);
    expect(await getApplication(db, alex, a)).toMatchObject({ stage: "interviewing", note: null });
    expect(await markApplied(db, alex, "nope")).toBe(false);
    expect(await markApplied(db, alex, "00000000-0000-4000-8000-000000000000")).toBe(false);
    expect(await getApplication(db, sam, a)).toBeUndefined();
    expect(await getApplication(db, alex, "nope")).toBeUndefined();
  });

  it("notes and clears an interview day, only on the owner's tracked jobs", async () => {
    await markApplied(db, alex, a);
    expect(await setInterviewDay(db, alex, a, "2026-12-29")).toBe(true);
    expect((await getApplication(db, alex, a))?.interviewOn).toBe("2026-12-29");
    expect((await listApplications(db, alex))[0]?.interviewOn).toBe("2026-12-29");
    expect(await setInterviewDay(db, sam, a, "2026-12-30")).toBe(false);
    expect(await setInterviewDay(db, alex, b, "2026-12-30")).toBe(false);
    expect(await setInterviewDay(db, alex, a, "2026-02-30")).toBe(false);
    expect((await getApplication(db, alex, a))?.interviewOn).toBe("2026-12-29");
    expect(await setInterviewDay(db, alex, a, null)).toBe(true);
    expect((await getApplication(db, alex, a))?.interviewOn).toBeNull();
  });

  it("lists upcoming interviews soonest first, leaving out past days and closed applications", async () => {
    await markApplied(db, alex, a);
    await markApplied(db, alex, b);
    await setInterviewDay(db, alex, a, "2026-12-29");
    await setInterviewDay(db, alex, b, "2026-12-28");
    const ids = async (today: string) =>
      (await upcomingInterviews(db, alex, today)).map((x) => [x.id, x.interviewOn]);
    expect(await ids("2026-12-27")).toEqual([
      [b, "2026-12-28"],
      [a, "2026-12-29"],
    ]);
    expect(await ids("2026-12-29")).toEqual([[a, "2026-12-29"]]);
    expect(await ids("2026-12-30")).toEqual([]);
    await updateApplication(db, alex, b, { stage: "rejected" });
    expect(await ids("2026-12-27")).toEqual([[a, "2026-12-29"]]);
    expect(await upcomingInterviews(db, sam, "2026-12-27")).toEqual([]);
    expect(await upcomingInterviews(db, alex, "not a day")).toEqual([]);
    const [first] = await upcomingInterviews(db, alex, "2026-12-27");
    expect(typeof first?.title).toBe("string");
    expect(typeof first?.companyName).toBe("string");
  });

  it("updates stage and note only for the owner's tracked jobs", async () => {
    await markApplied(db, alex, a);
    expect(await updateApplication(db, sam, a, { stage: "offer" })).toBe(false);
    expect(await updateApplication(db, alex, b, { stage: "offer" })).toBe(false);
    expect(await updateApplication(db, alex, "nope", { stage: "offer" })).toBe(false);
    await updateApplication(db, alex, a, { stage: "offer", note: "Call Tue" });
    await updateApplication(db, alex, a, { stage: "hired" });
    expect(await getApplication(db, alex, a)).toMatchObject({ stage: "hired", note: "Call Tue" });
    await updateApplication(db, alex, a, { stage: "hired", note: null });
    expect((await getApplication(db, alex, a))?.note).toBeNull();
  });

  it("looks up stages for a page of results, only the person's own", async () => {
    await markApplied(db, alex, a);
    await markApplied(db, alex, b);
    await updateApplication(db, alex, b, { stage: "interviewing" });
    await markApplied(db, sam, c);
    const stages = await applicationStages(db, alex, [a, b, c, "nope"]);
    expect([...stages.entries()].sort()).toEqual(
      [
        [a, "applied"],
        [b, "interviewing"],
      ].sort(),
    );
    expect((await applicationStages(db, alex, [])).size).toBe(0);
  });

  it("saves and clears a private note without touching the stage", async () => {
    await markApplied(db, alex, a);
    await updateApplication(db, alex, a, { stage: "interviewing" });
    expect(await setApplicationNote(db, alex, a, "Spoke to Priya; panel next week")).toBe(true);
    expect(await getApplication(db, alex, a)).toMatchObject({
      stage: "interviewing",
      note: "Spoke to Priya; panel next week",
    });
    expect(await setApplicationNote(db, sam, a, "not mine")).toBe(false);
    expect(await setApplicationNote(db, alex, b, "untracked")).toBe(false);
    expect(await setApplicationNote(db, alex, "nope", "bad id")).toBe(false);
    expect((await getApplication(db, alex, a))?.note).toBe("Spoke to Priya; panel next week");
    expect(await setApplicationNote(db, alex, a, null)).toBe(true);
    expect(await getApplication(db, alex, a)).toMatchObject({ stage: "interviewing", note: null });
  });

  it("trims notes, treats blank as no note and caps the length", () => {
    expect(ApplicationNote.parse("  call back Friday  ")).toBe("call back Friday");
    expect(ApplicationNote.parse("   ")).toBeNull();
    expect(ApplicationNote.safeParse("x".repeat(MAX_NOTE_LENGTH + 1)).success).toBe(false);
  });

  it("lists active applications before finished ones, newest update first", async () => {
    await markApplied(db, alex, a);
    await markApplied(db, alex, b);
    await markApplied(db, alex, c);
    await updateApplication(db, alex, a, { stage: "rejected" });
    await updateApplication(db, alex, b, { stage: "interviewing" });
    const list = await listApplications(db, alex);
    expect(list.map((j) => [j.title, j.stage])).toEqual([
      ["Job 2", "interviewing"],
      ["Job 3", "applied"],
      ["Job 1", "rejected"],
    ]);
    expect(list[0]).toMatchObject({ companyName: "Acme", companyDomain: "acme.example" });
    expect(await listApplications(db, sam)).toEqual([]);
    await removeApplication(db, alex, a);
    await removeApplication(db, alex, "nope");
    expect(await listApplications(db, alex)).toHaveLength(2);
  });

  it("asks about recent Apply clicks that aren't tracked yet", async () => {
    await db.insert(events).values([
      { userId: alex, jobId: a, type: "apply_click", at: daysAgo(1) },
      { userId: alex, jobId: a, type: "apply_click", at: daysAgo(3) },
      { userId: alex, jobId: b, type: "apply_click", at: daysAgo(2) },
      { userId: alex, jobId: c, type: "apply_click", at: daysAgo(20) },
      { userId: alex, jobId: hidden, type: "apply_click", at: daysAgo(1) },
      { userId: alex, jobId: c, type: "view", at: daysAgo(1) },
      { userId: sam, jobId: c, type: "apply_click", at: daysAgo(1) },
    ]);
    let pending = await applyClicksToConfirm(db, alex, NOW);
    expect(pending.map((j) => j.id)).toEqual([a, b]);
    expect(pending[0]!.clickedAt).toEqual(daysAgo(1));
    expect(await clickedApply(db, alex, a, NOW)).toBe(true);
    expect(await clickedApply(db, alex, c, NOW)).toBe(false);
    expect(await clickedApply(db, alex, "nope", NOW)).toBe(false);

    await markApplied(db, alex, a);
    pending = await applyClicksToConfirm(db, alex, NOW);
    expect(pending.map((j) => j.id)).toEqual([b]);
  });

  it("validates stages and notes", () => {
    expect(ApplicationStage.safeParse("offer").success).toBe(true);
    expect(ApplicationStage.safeParse("ghosted").success).toBe(false);
    expect(ApplicationNote.parse("  ")).toBeNull();
    expect(ApplicationNote.parse(" hi ")).toBe("hi");
    expect(ApplicationNote.safeParse("x".repeat(501)).success).toBe(false);
  });
});

describe("follow-up nudges", () => {
  it("are due only at Applied, after a week with no update", () => {
    expect(followUpDue({ stage: "applied", updatedAt: daysAgo(6) }, NOW)).toBeNull();
    expect(followUpDue({ stage: "applied", updatedAt: daysAgo(7) }, NOW)).toBe(7);
    expect(followUpDue({ stage: "applied", updatedAt: daysAgo(12.5) }, NOW)).toBe(12);
    expect(followUpDue({ stage: "interviewing", updatedAt: daysAgo(30) }, NOW)).toBeNull();
    expect(followUpDue({ stage: "rejected", updatedAt: daysAgo(30) }, NOW)).toBeNull();
  });

  it("suggest a short check-in naming the role, company and date, never pay", () => {
    const note = followUpNote({
      title: "Data Engineer",
      companyName: "Fernwood Labs",
      appliedAt: new Date("2026-12-01T23:30:00Z"),
    });
    expect(note).toContain("the Data Engineer role at Fernwood Labs on December 1");
    expect(note.split("\n\n")).toHaveLength(3);
    expect(note).not.toMatch(/salary|pay|\$/i);
  });
});

describe("applicationSummary", () => {
  it("says where active applications stand, and nothing when none are active", () => {
    const a = (stage: ApplicationStage, days: number) => ({ stage, updatedAt: daysAgo(days) });
    expect(
      applicationSummary(
        [a("applied", 2), a("applied", 9), a("applied", 10), a("interviewing", 1), a("offer", 3)],
        NOW,
      ),
    ).toBe("3 waiting to hear back (2 for over a week) · 1 interviewing · 1 offer");
    expect(applicationSummary([a("offer", 1), a("offer", 2)], NOW)).toBe("2 offers");
    expect(applicationSummary([a("applied", 1)], NOW)).toBe("1 waiting to hear back");
    expect(applicationSummary([a("rejected", 1), a("hired", 1)], NOW)).toBeNull();
    expect(applicationSummary([], NOW)).toBeNull();
  });
});

describe("application filters", () => {
  it("sorts stages into All, Active, Interviewing and Closed", () => {
    expect(inApplicationFilter("rejected", "all")).toBe(true);
    expect(inApplicationFilter("applied", "active")).toBe(true);
    expect(inApplicationFilter("offer", "active")).toBe(true);
    expect(inApplicationFilter("hired", "active")).toBe(false);
    expect(inApplicationFilter("interviewing", "interviewing")).toBe(true);
    expect(inApplicationFilter("applied", "interviewing")).toBe(false);
    expect(inApplicationFilter("withdrawn", "closed")).toBe(true);
    expect(inApplicationFilter("interviewing", "closed")).toBe(false);
  });

  it("reads show= from the URL, falling back to All", () => {
    expect(parseApplicationFilter("closed")).toBe("closed");
    expect(parseApplicationFilter("nope")).toBe("all");
    expect(parseApplicationFilter(undefined)).toBe("all");
  });
});

describe("applicationsCsv", () => {
  it("writes one row per application, quoting cells and defusing formulas", () => {
    const row = {
      id: "j1",
      title: "Data Analyst, Growth",
      companyName: "Acme",
      location: null,
      stage: "rejected" as ApplicationStage,
      appliedAt: daysAgo(10),
      updatedAt: daysAgo(2),
      interviewOn: "2026-12-04",
      closedAt: daysAgo(1),
      note: '=HYPERLINK("x") said "no"\nline two',
    };
    const csv = applicationsCsv([row], (r) => `https://samepath.io/jobs/${r.id}`);
    expect(csv.split("\r\n")).toEqual([
      "Job title,Company,Location,Stage,Applied,Last update,Interview,Job status,Note,Link",
      `"Data Analyst, Growth",Acme,,Not selected,2026-11-29,2026-12-07,2026-12-04,Closed,"'=HYPERLINK(""x"") said ""no""\nline two",https://samepath.io/jobs/j1`,
      "",
    ]);
  });

  it("is just the header when nothing is tracked", () => {
    expect(applicationsCsv([], () => "")).toBe(
      "Job title,Company,Location,Stage,Applied,Last update,Interview,Job status,Note,Link\r\n",
    );
  });
});

describe("interviewNote", () => {
  it("counts down to the interview, then goes quiet", () => {
    expect(interviewNote(null, "2026-12-26")).toBeNull();
    expect(interviewNote("2026-12-25", "2026-12-26")).toBeNull();
    expect(interviewNote("2026-12-26", "2026-12-26")).toBe("Interview today");
    expect(interviewNote("2026-12-27", "2026-12-26")).toBe("Interview tomorrow (Sun, Dec 27)");
    expect(interviewNote("2026-12-29", "2026-12-26")).toBe("Interview in 3 days (Tue, Dec 29)");
    expect(interviewNote("2027-01-18", "2026-12-26")).toBe("Interview on Mon, Jan 18");
  });

  it("only takes real days", () => {
    expect(InterviewDay.safeParse("2026-02-30").success).toBe(false);
    expect(InterviewDay.safeParse("12/29/2026").success).toBe(false);
    expect(InterviewDay.safeParse("2026-12-29").success).toBe(true);
  });
});
