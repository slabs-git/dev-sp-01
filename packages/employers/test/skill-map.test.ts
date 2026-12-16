import { companies, companyMembers, jobs, pipelineEntries, users } from "@samepath/db";
import { createTestDb } from "@samepath/db/testing";
import { addBlock, updateProfile } from "@samepath/members";
import { and, eq, sql } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { applyToJob, moveCandidate, postJob, skillMap } from "../src/index.js";

const url = process.env.DATABASE_URL;
if (!url && process.env.CI) throw new Error("DATABASE_URL must be set in CI");
const testDb = url ? await createTestDb("employer_skill_map") : undefined;
afterAll(() => testDb?.close());

const NOW = new Date("2026-12-01T12:00:00Z");
const DESCRIPTION = "Plan staffing for our support team with SQL, Excel and Forecasting. ".repeat(
  4,
);

describe.skipIf(!testDb)("skills map", () => {
  const db = testDb!.db;
  let company: string;
  let owner: string;
  let role: string;

  const person = async (
    email: string,
    blocks: Parameters<typeof addBlock>[2][],
    open = true,
  ): Promise<string> => {
    const [u] = await db
      .insert(users)
      .values({ email, name: email.split("@")[0]!, emailVerified: NOW })
      .returning();
    await updateProfile(db, u!.id, {
      headline: "Planner",
      salaryFloor: "",
      visibleToRecruiters: open,
      remotePref: "remote",
      locations: "Denver",
    });
    for (const b of blocks) await addBlock(db, u!.id, b);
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
    role = await postJob(db, company, {
      title: "Workforce planner",
      location: "Remote",
      remoteType: "remote",
      employmentType: "full_time",
      salaryMin: "70000",
      salaryMax: "90000",
      salaryPeriod: "year",
      description: DESCRIPTION,
      applyMethod: "samepath",
      mustHaveSkills: "SQL, Forecasting, Excel",
    });
    await db.update(jobs).set({ reviewStatus: "approved", postedAt: NOW }).where(eq(jobs.id, role));
  });

  it("is empty for a company with no roles, and lists roles with no one in them", async () => {
    expect(await skillMap(db, company, { jobIds: [] })).toEqual({
      roles: [],
      people: [],
      skills: [],
      more: 0,
    });
    const map = await skillMap(db, company);
    expect(map.roles).toEqual([
      { id: role, title: "Workforce planner", wanted: ["sql", "forecasting", "excel"], people: 0 },
    ]);
    expect(map.people).toEqual([]);
  });

  it("draws each person's skills with proof, must-haves first, and the gaps", async () => {
    const ana = await person("ana@example.com", [
      { title: "Planner", outcomes: "Cut overtime 18%", skills: "SQL, Forecasting, Python" },
    ]);
    const bo = await person("bo@example.com", [{ title: "Analyst", skills: "Tableau, SQL" }]);
    for (const userId of [ana, bo]) await applyToJob(db, { jobId: role, userId }, NOW);
    await moveCandidate(db, {
      companyId: company,
      jobId: role,
      userId: ana,
      stage: "interviewing",
      actorId: owner,
    });

    const map = await skillMap(db, company);
    expect(map.roles[0]!.people).toBe(2);
    const [first, second] = map.people;
    expect(first!.userId).toBe(ana);
    expect(first!.stage).toBe("interviewing");
    expect(first!.roles).toEqual([{ id: role, stage: "interviewing", label: "Interviewing" }]);
    expect(first!.skills.map((s) => [s.key, s.level, s.wanted])).toEqual([
      ["forecasting", "shown", true],
      ["sql", "shown", true],
      ["python", "shown", false],
    ]);
    expect(first!.gaps).toEqual(["Excel"]);
    expect(first!.fit).toBe(67);
    expect(second!.userId).toBe(bo);
    expect(second!.skills[0]).toMatchObject({ key: "sql", level: "stated", wanted: true });
    expect(map.skills[0]).toMatchObject({ key: "sql", count: 2, wanted: true });
  });

  it("leaves out passed people, closed roles and closed profiles that were only sourced", async () => {
    const ana = await person("ana@example.com", [{ title: "Planner", skills: "SQL" }]);
    const quiet = await person("quiet@example.com", [{ title: "Planner", skills: "SQL" }], false);
    const gone = await person("gone@example.com", [{ title: "Planner", skills: "SQL" }]);
    await applyToJob(db, { jobId: role, userId: ana }, NOW);
    await applyToJob(db, { jobId: role, userId: gone }, NOW);
    await moveCandidate(db, {
      companyId: company,
      jobId: role,
      userId: gone,
      stage: "passed",
      actorId: owner,
    });
    await db
      .insert(pipelineEntries)
      .values({ jobId: role, userId: quiet, companyId: company, stage: "shortlisted" });

    expect((await skillMap(db, company)).people.map((p) => p.userId)).toEqual([ana]);

    await db
      .update(jobs)
      .set({ closedAt: NOW })
      .where(and(eq(jobs.id, role)));
    expect(await skillMap(db, company)).toMatchObject({ roles: [], people: [] });
  });
});
