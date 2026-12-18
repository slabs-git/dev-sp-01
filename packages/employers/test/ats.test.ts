import { applications, companies, companyMembers, jobs, sources, users } from "@samepath/db";
import { createTestDb } from "@samepath/db/testing";
import { addBlock, updateProfile } from "@samepath/members";
import { and, eq, sql } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import {
  applyToJob,
  candidateDetail,
  companyPipeline,
  jobPipeline,
  moveCandidate,
  myApplication,
  PostInput,
  postJob,
  removeFromPipeline,
  shortlistCandidate,
  stageCounts,
} from "../src/index.js";

const url = process.env.DATABASE_URL;
if (!url && process.env.CI) throw new Error("DATABASE_URL must be set in CI");
const testDb = url ? await createTestDb("employer_ats") : undefined;
afterAll(() => testDb?.close());

const NOW = new Date("2026-12-01T12:00:00Z");
const DAY = 86_400_000;
const MIN = 60_000;
const DESCRIPTION =
  "Build our data platform with Python, SQL, dbt and Airflow on AWS. You will own pipelines end to end. ".repeat(
    4,
  );

describe.skipIf(!testDb)("applicant tracking", () => {
  const db = testDb!.db;
  let company: string;
  let owner: string;
  let direct: string;
  let imported: string;

  const person = async (email: string, name: string, open = true) => {
    const [u] = await db.insert(users).values({ email, name, emailVerified: NOW }).returning();
    await updateProfile(db, u!.id, {
      headline: "Data engineer",
      salaryFloor: "",
      visibleToRecruiters: open,
      remotePref: "remote",
      locations: "Denver",
    });
    await addBlock(db, u!.id, {
      title: "Data Engineer",
      org: "Acme",
      outcomes: "Cut cost",
      skills: "Python, SQL",
    });
    return u!.id;
  };

  beforeEach(async () => {
    await db.execute(sql`truncate users, companies, sources, jobs, skills cascade`);
    const [c] = await db
      .insert(companies)
      .values({ name: "Fernwood Labs", domain: "fernwood.example" })
      .returning();
    company = c!.id;
    const [o] = await db
      .insert(users)
      .values({ email: "olive@fernwood.example", name: "Olive Park" })
      .returning();
    owner = o!.id;
    await db.insert(companyMembers).values({ companyId: company, userId: owner, role: "owner" });
    direct = await postJob(db, company, {
      title: "Data Engineer",
      location: "Remote",
      remoteType: "remote",
      employmentType: "full_time",
      salaryMin: "120000",
      salaryMax: "150000",
      salaryPeriod: "year",
      description: DESCRIPTION,
      applyMethod: "samepath",
    });
    await db.update(jobs).set({ reviewStatus: "approved" }).where(eq(jobs.id, direct));
    const [s] = await db
      .insert(sources)
      .values({ kind: "ats", name: "greenhouse:fernwood", companyId: company })
      .returning();
    const [j] = await db
      .insert(jobs)
      .values({
        companyId: company,
        sourceId: s!.id,
        externalId: "1",
        title: "Analytics Engineer",
        normalizedTitle: "analytics engineer",
        descriptionHtml: "",
        descriptionText: DESCRIPTION,
        fingerprint: "fp-1",
        applyUrl: "https://fernwood.example/1",
      })
      .returning();
    imported = j!.id;
  });

  it("posts with applications on samepath and needs a link otherwise", async () => {
    const [row] = await db.select().from(jobs).where(eq(jobs.id, direct));
    expect(row).toMatchObject({
      applyOnSamepath: true,
      applyUrl: `/jobs/${direct}/application`,
    });
    const base = {
      title: "X Role",
      location: "Remote",
      remoteType: "remote",
      employmentType: "full_time",
      salaryMin: "100000",
      salaryMax: "120000",
      salaryPeriod: "year",
      description: DESCRIPTION,
    } as const;
    expect(PostInput.safeParse({ ...base, applyMethod: "link" }).error?.issues[0]?.message).toBe(
      "Enter the full link where people apply, starting with https://",
    );
    expect(PostInput.safeParse({ ...base, applyMethod: "samepath" }).success).toBe(true);
  });

  it("puts an applicant in the pipeline, even when not open to work, once", async () => {
    const ada = await person("ada@example.com", "Ada Byron", false);
    expect(await applyToJob(db, { jobId: imported, userId: ada })).toEqual({
      ok: false,
      reason: "not_found",
    });
    expect(
      await applyToJob(db, { jobId: direct, userId: ada, note: "x".repeat(2000) }),
    ).toMatchObject({ ok: false, reason: "too_long" });
    expect(
      await applyToJob(
        db,
        { jobId: direct, userId: ada, note: "I built this at Acme.", shareEmail: true },
        NOW,
      ),
    ).toEqual({ ok: true, already: false });
    expect(await applyToJob(db, { jobId: direct, userId: ada }, NOW)).toEqual({
      ok: true,
      already: true,
    });
    expect(await myApplication(db, direct, ada)).toMatchObject({ source: "applied" });
    // It joins their own tracker too.
    const tracked = await db
      .select()
      .from(applications)
      .where(and(eq(applications.userId, ada), eq(applications.jobId, direct)));
    expect(tracked).toHaveLength(1);

    const board = await jobPipeline(db, company, direct, owner, new Date(NOW.getTime() + 9 * DAY));
    const card = board?.find((c) => c.stage === "applied")?.cards[0];
    expect(card).toMatchObject({
      source: "applied",
      daysInStage: 9,
      stale: true,
      candidate: { name: "Ada B.", hidden: false },
    });

    const detail = await candidateDetail(db, company, direct, ada, owner, NOW);
    expect(detail).toMatchObject({
      source: "applied",
      applicationNote: "I built this at Acme.",
      email: "ada@example.com",
      history: [{ from: null, to: "applied", by: null }],
    });
  });

  it("logs every move, keeps a pass reason, and moves a sourced person up when they apply", async () => {
    const ben = await person("ben@example.com", "Ben Okafor");
    expect(
      await shortlistCandidate(
        db,
        {
          companyId: company,
          jobId: direct,
          userId: ben,
          addedBy: owner,
        },
        new Date(NOW.getTime() - 3 * MIN),
      ),
    ).toEqual({ ok: true });
    await applyToJob(db, { jobId: direct, userId: ben }, new Date(NOW.getTime() - 2 * MIN));
    const move = (stage: string, reason: string | null = null, at = NOW) =>
      moveCandidate(
        db,
        { companyId: company, jobId: direct, userId: ben, stage, actorId: owner, reason },
        at,
      );
    expect(await move("screening", null, new Date(NOW.getTime() - MIN))).toBe(true);
    expect(await move("passed", "Pay expectations")).toBe(true);
    const detail = await candidateDetail(db, company, direct, ben, owner, NOW);
    expect(detail?.passReason).toBe("Pay expectations");
    expect(detail?.email).toBeNull();
    expect(detail?.history.map((h) => [h.from, h.to, h.by])).toEqual([
      [null, "shortlisted", "Olive Park"],
      ["shortlisted", "applied", null],
      ["applied", "screening", "Olive Park"],
      ["screening", "passed", "Olive Park"],
    ]);
    // Out of passed, the reason goes.
    await move("interviewing");
    expect((await candidateDetail(db, company, direct, ben, owner, NOW))?.passReason).toBeNull();

    const all = await companyPipeline(db, company, owner, {}, NOW);
    expect(all.funnel.interviewing).toBe(1);
    expect(all.roles).toEqual([{ id: direct, title: "Data Engineer", active: 1 }]);
    expect(all.rows[0]?.job.title).toBe("Data Engineer");
    expect((await companyPipeline(db, company, owner, { jobIds: [] })).rows).toEqual([]);

    expect(await removeFromPipeline(db, company, direct, ben)).toBe(true);
    expect((await companyPipeline(db, company, owner)).rows).toEqual([]);
  });

  it("lists someone on two roles once per role, with the same profile on each", async () => {
    const second = await postJob(db, company, {
      title: "Analytics Lead",
      location: "Remote",
      remoteType: "remote",
      employmentType: "full_time",
      salaryMin: "120000",
      salaryMax: "150000",
      salaryPeriod: "year",
      description: DESCRIPTION,
      applyMethod: "samepath",
    });
    await db.update(jobs).set({ reviewStatus: "approved" }).where(eq(jobs.id, second));
    const a = await person("a@example.com", "Ann Lee");
    const b = await person("b@example.com", "Bo Kim", false);
    await applyToJob(db, { jobId: direct, userId: a }, NOW);
    await applyToJob(db, { jobId: second, userId: a }, NOW);
    await applyToJob(db, { jobId: second, userId: b }, NOW);
    const all = await companyPipeline(db, company, owner, {}, NOW);
    expect(all.roles.map((r) => r.title)).toEqual(["Analytics Lead", "Data Engineer"]);
    expect(all.rows).toHaveLength(3);
    const ann = all.rows.filter((r) => r.candidate.userId === a);
    expect(ann.map((r) => r.job.id).sort()).toEqual([direct, second].sort());
    expect(ann[0]?.candidate.headline).toBe("Data engineer");
    expect(ann[0]?.candidate.matched).toEqual(ann[1]?.candidate.matched);
    // Applying shows Bo to this company even though Bo isn't open to recruiters.
    expect(all.rows.find((r) => r.candidate.userId === b)?.candidate.hidden).toBe(false);
    // The batched list says the same as each role's own board.
    const board = await jobPipeline(db, company, second, owner, NOW);
    expect(board?.flatMap((c) => c.cards).map((c) => c.candidate)).toEqual(
      all.rows.filter((r) => r.job.id === second).map((r) => r.candidate),
    );
  });

  it("counts people at each stage per role, for the roles list", async () => {
    const a = await person("a@example.com", "Ann Lee");
    const b = await person("b@example.com", "Bo Kim");
    await applyToJob(db, { jobId: direct, userId: a }, NOW);
    await applyToJob(db, { jobId: direct, userId: b }, NOW);
    await moveCandidate(db, {
      companyId: company,
      jobId: direct,
      userId: b,
      stage: "screening",
      actorId: owner,
      reason: null,
    });
    const counts = await stageCounts(db, company);
    expect(counts.get(direct)).toMatchObject({ applied: 1, screening: 1, hired: 0 });
    expect(counts.has(imported)).toBe(false);
    expect((await stageCounts(db, company, { jobIds: [imported] })).size).toBe(0);
    expect((await stageCounts(db, company, { jobIds: [] })).size).toBe(0);
    expect((await stageCounts(db, "not-a-uuid")).size).toBe(0);
  });

  it("won't take applications for a closed role", async () => {
    const cy = await person("cy@example.com", "Cy Tan");
    await db.update(jobs).set({ closedAt: NOW }).where(eq(jobs.id, direct));
    expect(await applyToJob(db, { jobId: direct, userId: cy })).toEqual({
      ok: false,
      reason: "closed",
    });
  });
});
