import { companies, events, jobs, sources, users } from "@samepath/db";
import { createTestDb } from "@samepath/db/testing";
import { addBlock, updateProfile, updatePublicSettings } from "@samepath/members";
import { eq, sql } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import {
  dailyViews,
  declineInvite,
  inviteCandidate,
  invitesFor,
  jobInsights,
  matchCandidates,
  matchCounts,
  siteApplyRate,
} from "../src/index.js";

const url = process.env.DATABASE_URL;
if (!url && process.env.CI) throw new Error("DATABASE_URL must be set in CI");
const testDb = url ? await createTestDb("employer_insights") : undefined;
afterAll(() => testDb?.close());

const NOW = new Date("2026-11-28T12:00:00Z");
const DAY = 86_400_000;
const DESCRIPTION =
  "Build our data platform with Python, SQL, dbt and Airflow on AWS. You will own pipelines end to end, partner with analysts, and set up testing and observability. ".repeat(
    6,
  );

describe.skipIf(!testDb)("employer insights", () => {
  const db = testDb!.db;
  let company: string;
  let other: string;
  let jobId: string;
  let recruiter: string;

  const person = async (
    email: string,
    name: string | null,
    opts: { open?: boolean; floor?: string; skills?: string; headline?: string } = {},
  ) => {
    const [u] = await db.insert(users).values({ email, name }).returning();
    await updateProfile(db, u!.id, {
      headline: opts.headline ?? "Data engineer",
      salaryFloor: opts.floor ?? "",
      visibleToRecruiters: opts.open ?? true,
      remotePref: "remote",
      locations: "Denver",
    });
    await addBlock(db, u!.id, {
      title: "Data Engineer",
      org: "Acme",
      outcomes: "Cut cost 30%",
      skills: opts.skills ?? "Python, SQL",
    });
    return u!.id;
  };

  const job = async (
    companyId: string,
    sourceId: string,
    n: number,
    extra: Partial<typeof jobs.$inferInsert> = {},
  ) => {
    const [j] = await db
      .insert(jobs)
      .values({
        companyId,
        sourceId,
        externalId: String(n),
        title: "Senior Data Engineer",
        normalizedTitle: "senior data engineer",
        descriptionHtml: "",
        descriptionText: DESCRIPTION,
        fingerprint: `fp-${String(n)}`,
        applyUrl: `https://example.com/jobs/${String(n)}`,
        salaryMin: 150_000,
        salaryMax: 190_000,
        salaryCurrency: "USD",
        salaryPeriod: "year",
        postedAt: new Date(NOW.getTime() - 10 * DAY),
        ...extra,
      })
      .returning();
    return j!.id;
  };

  beforeEach(async () => {
    await db.execute(sql`truncate users, companies, sources, jobs, skills cascade`);
    const [c, o] = await db
      .insert(companies)
      .values([
        { name: "Fernwood Labs", domain: "fernwood.example" },
        { name: "Other Co", domain: "other.example" },
      ])
      .returning();
    company = c!.id;
    other = o!.id;
    const [s, s2] = await db
      .insert(sources)
      .values([
        { kind: "ats", name: "greenhouse:fernwood", companyId: company },
        { kind: "ats", name: "greenhouse:other", companyId: other },
      ])
      .returning();
    jobId = await job(company, s!.id, 1);
    // Market: five similar roles elsewhere with midpoints 140k..180k (median 160k).
    for (let i = 0; i < 5; i++)
      await job(other, s2!.id, 100 + i, {
        salaryMin: 130_000 + i * 10_000,
        salaryMax: 150_000 + i * 10_000,
      });
    const [r] = await db.insert(users).values({ email: "jordan@fernwood.example" }).returning();
    recruiter = r!.id;
  });

  it("reports reach, conversion, pay against the market and listing health", async () => {
    const at = (daysAgo: number) => new Date(NOW.getTime() - daysAgo * DAY);
    await db.insert(events).values([
      { jobId, type: "view", at: at(0) },
      { jobId, type: "view", at: at(0) },
      { jobId, type: "view", at: at(3) },
      { jobId, type: "view", at: at(20) },
      { jobId, type: "apply_click", at: at(1) },
      { jobId, type: "save", at: at(2) },
    ]);
    const i = await jobInsights(db, company, jobId, NOW);
    expect(i).toMatchObject({
      title: "Senior Data Engineer",
      status: "live",
      source: "imported",
      views: 4,
      applyClicks: 1,
      saves: 1,
      applyRate: 0.25,
      daysLive: 10,
      invites: 0,
    });
    expect(i?.daily).toHaveLength(14);
    expect(i?.daily.at(-1)).toBe(2);
    expect(i?.daily.at(-4)).toBe(1);
    expect(i?.daily.reduce((a, b) => a + b, 0)).toBe(3);
    // Midpoint 170k against a 160k median.
    expect(i?.pay).toEqual({ deltaPct: 6, comparables: 5, median: 160_000 });
    expect(i?.skills).toEqual(["airflow", "aws", "dbt", "observability", "python", "sql"]);
    expect(i?.checklist.map((c) => [c.id, c.done])).toEqual([
      ["pay", true],
      ["skills", true],
      ["detail", true],
      ["confirmed", false],
    ]);
    expect(await siteApplyRate(db, NOW)).toBe(0.25);
    expect(await jobInsights(db, other, jobId, NOW)).toBeNull();
    expect(await jobInsights(db, company, "nope", NOW)).toBeNull();
    expect((await dailyViews(db, [], NOW)).size).toBe(0);
  });

  it("matches open-to-work candidates by skill, without leaking private details", async () => {
    const strong = await person("ren@example.com", "Ren Okafor", {
      skills: "Python, SQL, dbt, Airflow, k8s",
    });
    const weak = await person("ash@example.com", "Ash", { skills: "SQL, Excel" });
    await person("hidden@example.com", "Hidden Person", {
      open: false,
      skills: "Python, SQL, dbt, Airflow, AWS",
    });
    await person("pricey@example.com", "Too Pricey", {
      floor: "250000",
      skills: "Python, SQL, dbt, Airflow, AWS",
    });
    await person("none@example.com", "No Overlap", { skills: "Figma" });
    await updatePublicSettings(db, strong, {
      isPublic: true,
      handle: "ren",
      displayName: "Ren O.",
    });

    const result = await matchCandidates(db, company, jobId);
    expect(result?.jobSkills).toEqual(["airflow", "aws", "dbt", "observability", "python", "sql"]);
    expect(result?.candidates.map((c) => [c.name, c.score, c.handle])).toEqual([
      ["Ren O.", 67, "ren"],
      ["Ash", 17, null],
    ]);
    expect(result?.candidates[0]).toMatchObject({
      matched: ["airflow", "dbt", "python", "sql"],
      missing: ["aws", "observability"],
      workPref: "remote",
      locations: ["Denver"],
      invited: false,
      initials: "RO",
    });
    const json = JSON.stringify(result);
    for (const secret of ["@example.com", "250000", "Hidden Person", "Too Pricey"])
      expect(json).not.toContain(secret);
    expect(weak).toBeTruthy();

    expect((await matchCounts(db, company)).get(jobId)).toBe(1);
    expect(await matchCandidates(db, other, jobId)).toBeNull();
  });

  it("shows a first name and initial for people without a public card", async () => {
    await person("sam@example.com", "Sam Rivera Jones", { skills: "Python" });
    await person("x@example.com", null, { skills: "Python" });
    const names = (await matchCandidates(db, company, jobId))?.candidates.map((c) => c.name);
    expect(names?.sort()).toEqual(["Open-to-work member", "Sam J."]);
  });

  it("shows no matches for a listing that isn't live yet", async () => {
    await person("ren@example.com", "Ren", { skills: "Python, SQL, dbt, Airflow" });
    await db.update(jobs).set({ reviewStatus: "pending" }).where(eq(jobs.id, jobId));
    expect((await matchCandidates(db, company, jobId))?.candidates).toEqual([]);
    expect((await matchCounts(db, company)).has(jobId)).toBe(false);
    await db.update(jobs).set({ reviewStatus: "approved" }).where(eq(jobs.id, jobId));
    expect((await matchCandidates(db, company, jobId))?.candidates).toHaveLength(1);
  });

  it("returns no matches when a listing names no skills", async () => {
    await person("ren@example.com", "Ren", { skills: "Python" });
    await db
      .update(jobs)
      .set({ title: "Team member", descriptionText: "Join us." })
      .where(eq(jobs.id, jobId));
    expect(await matchCandidates(db, company, jobId)).toEqual({ jobSkills: [], candidates: [] });
    expect((await matchCounts(db, company)).get(jobId)).toBe(0);
  });

  it("invites a candidate once, through samepath, and lists it for them", async () => {
    const ren = await person("ren@example.com", "Ren Okafor", { skills: "Python, SQL" });
    const first = await inviteCandidate(db, {
      companyId: company,
      jobId,
      userId: ren,
      invitedBy: recruiter,
      note: "  Loved your claims pipeline work.  ",
    });
    expect(first).toMatchObject({
      ok: true,
      email: "ren@example.com",
      firstName: "Ren",
      jobTitle: "Senior Data Engineer",
      companyName: "Fernwood Labs",
    });
    expect(
      await inviteCandidate(db, { companyId: company, jobId, userId: ren, invitedBy: recruiter }),
    ).toEqual({ ok: false, message: "You’ve already invited this person to this role." });
    expect((await matchCandidates(db, company, jobId))?.candidates[0]?.invited).toBe(true);
    expect((await jobInsights(db, company, jobId, NOW))?.invites).toBe(1);
    expect(await invitesFor(db, ren)).toMatchObject([
      {
        jobId,
        title: "Senior Data Engineer",
        company: "Fernwood Labs",
        note: "Loved your claims pipeline work.",
        open: true,
      },
    ]);

    // The candidate says no: the employer sees it, and it can only happen once.
    expect(await declineInvite(db, ren, jobId, NOW)).toEqual({
      invitedBy: recruiter,
      companyId: company,
      jobTitle: "Senior Data Engineer",
    });
    expect(await declineInvite(db, ren, jobId, NOW)).toBeNull();
    expect(await declineInvite(db, ren, "nope", NOW)).toBeNull();
    expect((await invitesFor(db, ren))[0]?.response).toBe("not_interested");
    expect((await matchCandidates(db, company, jobId))?.candidates[0]).toMatchObject({
      invited: true,
      declined: true,
    });

    const closed = await person("kim@example.com", "Kim", { open: false });
    expect(
      await inviteCandidate(db, {
        companyId: company,
        jobId,
        userId: closed,
        invitedBy: recruiter,
      }),
    ).toEqual({ ok: false, message: "That candidate isn’t open to work any more." });
    expect(
      await inviteCandidate(db, { companyId: other, jobId, userId: ren, invitedBy: recruiter }),
    ).toMatchObject({ ok: false });
    expect(
      await inviteCandidate(db, {
        companyId: company,
        jobId,
        userId: "nope",
        invitedBy: recruiter,
      }),
    ).toMatchObject({ ok: false });
    await db.update(jobs).set({ closedAt: NOW }).where(eq(jobs.id, jobId));
    expect(
      await inviteCandidate(db, {
        companyId: company,
        jobId,
        userId: closed,
        invitedBy: recruiter,
      }),
    ).toEqual({ ok: false, message: "Only live listings can send invites." });
    expect((await invitesFor(db, ren))[0]?.open).toBe(false);
  });
});
