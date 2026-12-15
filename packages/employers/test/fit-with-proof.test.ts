import { applications, companies, companyMembers, pipelineEntries, users } from "@samepath/db";
import { createTestDb } from "@samepath/db/testing";
import { addBlock, updateProfile } from "@samepath/members";
import { and, eq, sql } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import {
  applicantStatuses,
  applicantUpdate,
  applyToJob,
  candidateDetail,
  degreeAsk,
  inviteCandidate,
  INVITES_PER_MONTH,
  invitesThisMonth,
  jobPipeline,
  moveCandidate,
  parseMustHaves,
  parseTalentFilters,
  postJob,
  replyRecord,
  roleSkillSettings,
  searchTalent,
  setMustHaves,
  setSkillsFirst,
  suggestMustHaves,
  waitingCounts,
} from "../src/index.js";
import { jobs, jobInvites } from "@samepath/db";

const url = process.env.DATABASE_URL;
if (!url && process.env.CI) throw new Error("DATABASE_URL must be set in CI");
const testDb = url ? await createTestDb("employer_fit") : undefined;
afterAll(() => testDb?.close());

const NOW = new Date("2026-12-01T12:00:00Z");
const DAY = 86_400_000;
const DESCRIPTION =
  "Plan staffing for our support team with SQL, Excel, Forecasting and Tableau. A bachelor's degree is preferred. ".repeat(
    3,
  );

describe("role text helpers", () => {
  it("reads typed must-haves into comparable keys", () => {
    expect(parseMustHaves("SQL, sql;  Forecasting\nk8s")).toEqual([
      "sql",
      "forecasting",
      "kubernetes",
    ]);
    expect(parseMustHaves(null)).toEqual([]);
  });

  it("suggests skills from the title first", () => {
    const got = suggestMustHaves("Tableau analyst", "You will use SQL and Excel every day.");
    expect(got[0]).toBe("tableau");
    expect(got).toEqual(expect.arrayContaining(["sql", "excel"]));
  });

  it("notices a degree requirement, and leaves ordinary words alone", () => {
    expect(degreeAsk("Bachelor's degree in finance required")).toMatch(/bachelor/i);
    expect(degreeAsk("BS or BA preferred")).toBe("BS");
    expect(degreeAsk("An MBA is a plus")).toBe("MBA");
    expect(degreeAsk("Works as a team; knows the basics of SQL and has mastered Excel")).toBeNull();
  });
});

describe.skipIf(!testDb)("fit with proof", () => {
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

  it("stores must-haves and counts fit on them, with proof", async () => {
    const strong = await person("ana@example.com", [
      { title: "Planner", outcomes: "Cut overtime 18%", skills: "SQL, Forecasting" },
      { title: "Excel course", type: "education", skills: "Excel" },
    ]);
    const weak = await person("bo@example.com", [{ title: "Analyst", skills: "Tableau, SQL" }]);
    for (const userId of [weak, strong]) await applyToJob(db, { jobId: role, userId }, NOW);

    const columns = await jobPipeline(db, company, role, owner, NOW);
    const cards = columns!.find((c) => c.stage === "applied")!.cards;
    // Best fit first, whoever applied first.
    expect(cards.map((c) => c.candidate.userId)).toEqual([strong, weak]);
    expect(cards[0]!.candidate).toMatchObject({
      matched: ["sql", "forecasting", "excel"],
      missing: [],
      proven: ["sql", "forecasting"],
      levels: { sql: "shown", forecasting: "shown", excel: "stated" },
    });
    // Tableau is in the post but isn't a must-have, so it doesn't count.
    expect(cards[1]!.candidate).toMatchObject({ matched: ["sql"], proven: [], score: 33 });

    const detail = await candidateDetail(db, company, role, strong, owner, NOW);
    expect(detail!.proof.map((p) => [p.skill, p.level])).toEqual([
      ["sql", "shown"],
      ["forecasting", "shown"],
      ["excel", "stated"],
    ]);
    expect(detail!.proof[0]!.evidence[0]).toMatchObject({
      title: "Planner",
      outcome: "Cut overtime 18%",
    });
    const gaps = await candidateDetail(db, company, role, weak, owner, NOW);
    expect(gaps!.proof.find((p) => p.skill === "excel")).toMatchObject({
      level: null,
      evidence: [],
    });
  });

  it("lets the team change must-haves and switch to skills-first", async () => {
    const before = await roleSkillSettings(db, company, role);
    expect(before).toMatchObject({
      mustHave: ["sql", "forecasting", "excel"],
      skillsFirst: false,
    });
    expect(before!.suggested).toContain("tableau");
    expect(before!.degree).toMatch(/bachelor/i);

    expect(await setMustHaves(db, company, role, "a, b, c, d, e, f")).toMatchObject({ ok: false });
    expect(await setMustHaves(db, company, role, "")).toEqual({ ok: true });
    const cleared = await roleSkillSettings(db, company, role);
    expect(cleared!.mustHave).toEqual([]);
    expect(cleared!.wanted).toEqual(expect.arrayContaining(["sql", "tableau", "excel"]));

    expect(await setSkillsFirst(db, company, role, true)).toBe(true);
    expect((await roleSkillSettings(db, company, role))!.skillsFirst).toBe(true);
    // Another company can't touch it.
    const [other] = await db
      .insert(companies)
      .values({ name: "Other", domain: "other.example" })
      .returning();
    expect(await setSkillsFirst(db, other!.id, role, false)).toBe(false);
  });

  it("tells applicants where they stand and keeps their own list in step", async () => {
    const ana = await person("ana@example.com", [{ title: "Planner", skills: "SQL" }]);
    await applyToJob(db, { jobId: role, userId: ana }, NOW);
    expect((await applicantStatuses(db, ana)).get(role)).toMatchObject({
      label: "Received",
      closed: false,
    });

    await moveCandidate(
      db,
      { companyId: company, jobId: role, userId: ana, stage: "interviewing" },
      NOW,
    );
    const update = await applicantUpdate(db, { companyId: company, jobId: role, userId: ana }, NOW);
    expect(update).toMatchObject({ label: "Interviewing", jobTitle: "Workforce planner" });
    const [mine] = await db
      .select({ stage: applications.stage })
      .from(applications)
      .where(and(eq(applications.userId, ana), eq(applications.jobId, role)));
    expect(mine!.stage).toBe("interviewing");

    await moveCandidate(
      db,
      { companyId: company, jobId: role, userId: ana, stage: "passed", reason: "Pay expectations" },
      NOW,
    );
    const closeOut = await applicantUpdate(
      db,
      { companyId: company, jobId: role, userId: ana },
      NOW,
    );
    expect(closeOut!.label).toBe("Not moving forward");
    // The private reason never reaches the applicant.
    expect(JSON.stringify(closeOut)).not.toContain("Pay");
    expect((await applicantStatuses(db, ana)).get(role)).toMatchObject({ closed: true });
  });

  it("says nothing to people the team sourced", async () => {
    const bo = await person("bo@example.com", [{ title: "Analyst", skills: "SQL" }]);
    await db
      .insert(pipelineEntries)
      .values({ jobId: role, userId: bo, companyId: company, stage: "shortlisted" });
    await moveCandidate(db, { companyId: company, jobId: role, userId: bo, stage: "passed" }, NOW);
    expect(await applicantUpdate(db, { companyId: company, jobId: role, userId: bo })).toBeNull();
    expect((await applicantStatuses(db, bo)).size).toBe(0);
  });

  it("counts who is waiting and earns the reply badge from behaviour", async () => {
    const ids: string[] = [];
    for (const n of ["a", "b", "c", "d"]) {
      const id = await person(`${n}@example.com`, [{ title: "Planner", skills: "SQL" }]);
      ids.push(id);
      await applyToJob(db, { jobId: role, userId: id }, new Date(NOW.getTime() - 20 * DAY));
    }
    const at = new Date(NOW.getTime() - 18 * DAY);
    for (const id of ids.slice(0, 3))
      await moveCandidate(
        db,
        { companyId: company, jobId: role, userId: id, stage: "screening" },
        at,
      );

    // Three answered in two days, one never: 3 of 4 is short of 9 in 10.
    expect(await replyRecord(db, company, NOW)).toEqual({ judged: 4, onTime: 3, badge: false });
    // All four sit past a week in their stage.
    expect((await waitingCounts(db, company, {}, NOW)).get(role)).toBe(4);

    await db
      .delete(pipelineEntries)
      .where(and(eq(pipelineEntries.jobId, role), eq(pipelineEntries.userId, ids[3]!)));
    expect(await replyRecord(db, company, NOW)).toEqual({ judged: 3, onTime: 3, badge: true });

    // Someone who applied yesterday isn't held against the company yet.
    const fresh = await person("e@example.com", [{ title: "Planner", skills: "SQL" }]);
    await applyToJob(db, { jobId: role, userId: fresh }, new Date(NOW.getTime() - DAY));
    expect((await replyRecord(db, company, NOW)).judged).toBe(3);
  });

  it("caps invites each month and says why this person", async () => {
    const ana = await person("ana@example.com", [
      { title: "Planner", outcomes: "Cut overtime", skills: "SQL, Forecasting" },
    ]);
    const sent = await inviteCandidate(
      db,
      { companyId: company, jobId: role, userId: ana, invitedBy: owner },
      NOW,
    );
    expect(sent).toMatchObject({
      ok: true,
      fit: "You show 2 of 3 skills this role needs: SQL, Forecasting.",
    });
    expect(await invitesThisMonth(db, company, new Date())).toMatchObject({
      sent: 1,
      left: INVITES_PER_MONTH - 1,
    });

    // Fill the month, then the next invite is refused.
    const filler: string[] = [];
    for (let i = 0; i < INVITES_PER_MONTH - 1; i++) {
      const [u] = await db
        .insert(users)
        .values({ email: `f${String(i)}@example.com` })
        .returning();
      filler.push(u!.id);
    }
    await db
      .insert(jobInvites)
      .values(
        filler.map((userId) => ({ jobId: role, userId, companyId: company, invitedBy: owner })),
      );
    const bo = await person("bo@example.com", [{ title: "Analyst", skills: "SQL" }]);
    const refused = await inviteCandidate(db, {
      companyId: company,
      jobId: role,
      userId: bo,
      invitedBy: owner,
    });
    expect(refused).toMatchObject({ ok: false });
    expect(!refused.ok && refused.message).toContain("this month");
  });

  it("searches people by how well a skill is backed", async () => {
    const shown = await person("ana@example.com", [
      { title: "Planner", outcomes: "Cut overtime", skills: "Forecasting" },
    ]);
    const backed = await person("bo@example.com", [
      {
        title: "Forecast model",
        type: "project",
        skills: "Forecasting",
        sampleUrl: "https://example.com/model",
      },
    ]);
    await person("cy@example.com", [{ title: "Analyst", skills: "Forecasting" }]);
    await person("di@example.com", [{ title: "Hidden", skills: "Forecasting" }], false);

    const find = async (q: string) =>
      (await searchTalent(db, company, parseTalentFilters(new URLSearchParams(q)))).results
        .map((r) => r.userId)
        .sort();
    expect(await find("skills=forecasting")).toHaveLength(3);
    expect(await find("skills=forecasting&proof=shown")).toEqual([shown, backed].sort());
    expect(await find("skills=forecasting&proof=backed")).toEqual([backed]);
    const [hit] = (
      await searchTalent(
        db,
        company,
        parseTalentFilters(new URLSearchParams("skills=forecasting&proof=backed")),
      )
    ).results;
    expect(hit!.levels).toEqual({ forecasting: "backed" });
  });
});
