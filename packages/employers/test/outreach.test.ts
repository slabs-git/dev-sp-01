import { companies, companyMembers, jobs, sources, users } from "@samepath/db";
import { createTestDb } from "@samepath/db/testing";
import { addBlock, updateProfile } from "@samepath/members";
import { eq, sql } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import {
  clearOutcome,
  companyFacts,
  csvCell,
  declineInvite,
  declineReasons,
  deleteTalentSearch,
  deleteTemplate,
  employerThread,
  fillTemplate,
  getOutcome,
  hasFilters,
  hiringReport,
  inviteCandidate,
  invitesFor,
  inviteStats,
  listTalentSearches,
  listTemplates,
  markInviteViewed,
  markTalentSearchViewed,
  moveCandidate,
  parseTalentFilters,
  pipelineCsv,
  recordOutcome,
  replyInterested,
  saveTalentSearch,
  saveTemplate,
  searchTalent,
  sendEmployerMessage,
  setCompanyAbout,
  setContactShared,
  shortlistCandidate,
  talentQuery,
  templateBody,
  candidateThread,
} from "../src/index.js";

const url = process.env.DATABASE_URL;
if (!url && process.env.CI) throw new Error("DATABASE_URL must be set in CI");
const testDb = url ? await createTestDb("employer_outreach") : undefined;
afterAll(() => testDb?.close());

const NOW = new Date("2026-11-28T12:00:00Z");
const DAY = 86_400_000;
const HOUR = 3_600_000;
const DESCRIPTION = "Build our data platform with Python, SQL and dbt. ".repeat(10);
const NONE = "00000000-0000-4000-8000-000000000000";

describe.skipIf(!testDb)("outreach, search and outcomes", () => {
  const db = testDb!.db;
  let company: string;
  let other: string;
  let source: string;
  let directSource: string;
  let jobId: string;
  let recruiter: string;

  const candidate = async (
    email: string,
    name: string,
    opts: {
      skills?: string;
      open?: boolean;
      locations?: string;
      remote?: "remote" | "hybrid" | "onsite";
    } = {},
  ) => {
    const [u] = await db.insert(users).values({ email, name }).returning();
    await updateProfile(db, u!.id, {
      headline: `${name} the engineer`,
      salaryFloor: "",
      visibleToRecruiters: opts.open ?? true,
      remotePref: opts.remote ?? "remote",
      locations: opts.locations ?? "Denver, CO",
    });
    await addBlock(db, u!.id, {
      title: "Data Engineer",
      org: "Acme",
      outcomes: "Cut cost",
      skills: opts.skills ?? "Python, SQL, dbt",
    });
    return u!.id;
  };
  const job = async (
    sourceId: string,
    n: number,
    extra: Partial<typeof jobs.$inferInsert> = {},
  ) => {
    const [j] = await db
      .insert(jobs)
      .values({
        companyId: company,
        sourceId,
        externalId: String(n),
        title: "Senior Data Engineer",
        normalizedTitle: "senior data engineer",
        descriptionHtml: "",
        descriptionText: DESCRIPTION,
        fingerprint: `fp-${String(n)}`,
        applyUrl: `https://example.com/jobs/${String(n)}`,
        postedAt: new Date(NOW.getTime() - 20 * DAY),
        ...extra,
      })
      .returning();
    return j!.id;
  };
  const invite = async (userId: string, at = NOW, job = jobId) => {
    const r = await inviteCandidate(db, {
      companyId: company,
      jobId: job,
      userId,
      invitedBy: recruiter,
    });
    await db.execute(
      sql`update job_invites set created_at = ${at.toISOString()}::timestamptz where job_id = ${job} and user_id = ${userId}`,
    );
    return r;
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
    const [s, d] = await db
      .insert(sources)
      .values([
        { kind: "ats", name: "greenhouse:fernwood", companyId: company },
        { kind: "direct", name: "direct:fernwood", companyId: company },
      ])
      .returning();
    source = s!.id;
    directSource = d!.id;
    jobId = await job(source, 1, {
      salaryMin: 150_000,
      salaryMax: 190_000,
      salaryPeriod: "year",
      salaryCurrency: "USD",
    });
    const [r] = await db
      .insert(users)
      .values({ email: "jordan@fernwood.example", name: "Jordan Lee" })
      .returning();
    recruiter = r!.id;
    await db
      .insert(companyMembers)
      .values({ companyId: company, userId: recruiter, role: "recruiter" });
  });

  it("keeps invite templates per company and fills them in", async () => {
    const save = (title: string, body: string, companyId = company) =>
      saveTemplate(db, { companyId, createdBy: recruiter, title, body });
    expect(await save("", "x")).toMatchObject({ ok: false, field: "title" });
    expect(await save("x".repeat(61), "x")).toMatchObject({ ok: false, field: "title" });
    expect(await save("Warm", "  ")).toMatchObject({ ok: false, field: "body" });
    expect(await save("Warm", "x".repeat(501))).toMatchObject({ ok: false, field: "body" });
    const made = await save(
      "Warm",
      "Hi {first_name}, your work fits our {role} role at {company}.",
    );
    if (!made.ok) throw new Error("expected a template");
    expect(await listTemplates(db, company)).toMatchObject([{ title: "Warm" }]);
    expect(await listTemplates(db, other)).toEqual([]);
    expect(await listTemplates(db, "nope")).toEqual([]);
    expect(await templateBody(db, other, made.id)).toBeNull();
    expect(await templateBody(db, company, "nope")).toBeNull();
    const body = await templateBody(db, company, made.id);
    expect(
      fillTemplate(body!, { firstName: "Mae", role: "Data Engineer", company: "Fernwood Labs" }),
    ).toBe("Hi Mae, your work fits our Data Engineer role at Fernwood Labs.");
    expect(
      fillTemplate("Hi {first_name} {other}", { firstName: null, role: "", company: "" }),
    ).toBe("Hi there {other}");
    for (let i = 1; i < 20; i++) await save(`T${String(i)}`, "body");
    expect(await save("One more", "body")).toMatchObject({
      ok: false,
      message: expect.stringContaining("up to 20") as string,
    });
    expect(await deleteTemplate(db, other, made.id)).toBe(false);
    expect(await deleteTemplate(db, company, "nope")).toBe(false);
    expect(await deleteTemplate(db, company, made.id)).toBe(true);
  });

  it("tracks views, replies and why people said no", async () => {
    const mae = await candidate("mae@example.com", "Mae Rivera");
    const ren = await candidate("ren@example.com", "Ren Abara");
    const kim = await candidate("kim@example.com", "Kim Doe");
    const old = await candidate("old@example.com", "Ola Old");
    await invite(mae, new Date(NOW.getTime() - 3 * DAY));
    await invite(ren, new Date(NOW.getTime() - 2 * DAY));
    await invite(kim, new Date(NOW.getTime() - DAY));
    await invite(old, new Date(NOW.getTime() - 200 * DAY));
    const [maeInvite] = await invitesFor(db, mae);
    await markInviteViewed(db, mae, maeInvite!.id, NOW);
    await markInviteViewed(db, mae, maeInvite!.id, new Date(NOW.getTime() + DAY));
    await markInviteViewed(db, ren, maeInvite!.id, NOW);
    await markInviteViewed(db, mae, "nope", NOW);
    await replyInterested(db, mae, jobId, "", new Date(NOW.getTime() - 3 * DAY + 2 * HOUR));
    await declineInvite(db, ren, jobId, new Date(NOW.getTime() - 2 * DAY + 4 * HOUR), "pay");
    await declineInvite(db, kim, jobId, new Date(NOW.getTime() - DAY + 6 * HOUR), "nonsense");

    const stats = await inviteStats(db, company, { now: NOW });
    expect(stats).toMatchObject({
      sent: 3,
      viewed: 1,
      interested: 1,
      declined: 2,
      responseRate: 1,
      medianReplyHours: 4,
    });
    expect(stats.siteResponseRate).toBe(1);
    expect((await inviteStats(db, company, { jobId, now: NOW, days: 365 })).sent).toBe(4);
    expect(await inviteStats(db, "nope")).toMatchObject({ sent: 0, responseRate: null });
    expect(await inviteStats(db, company, { jobId: "nope" })).toMatchObject({ sent: 0 });
    expect(await declineReasons(db, company)).toEqual([{ reason: "pay", count: 1 }]);
    expect(await declineReasons(db, company, jobId)).toEqual([{ reason: "pay", count: 1 }]);
    expect(await declineReasons(db, other)).toEqual([]);
    expect(await declineReasons(db, company, "nope")).toEqual([]);
  });

  it("shows the employer an email only once the candidate shares it", async () => {
    const mae = await candidate("mae@example.com", "Mae Rivera");
    await invite(mae);
    const [inv] = await invitesFor(db, mae);
    expect(await setContactShared(db, mae, inv!.id, true, NOW)).toEqual({
      ok: false,
      message: "Say you’re interested first.",
    });
    expect(await setContactShared(db, mae, "nope", true)).toMatchObject({ ok: false });
    expect(await setContactShared(db, recruiter, inv!.id, true)).toMatchObject({ ok: false });
    await replyInterested(db, mae, jobId, "", NOW);
    expect((await employerThread(db, company, jobId, mae))?.contactEmail).toBeNull();
    expect(await setContactShared(db, mae, inv!.id, true, NOW)).toMatchObject({
      ok: true,
      shared: true,
      jobTitle: "Senior Data Engineer",
      invitedBy: recruiter,
    });
    expect((await employerThread(db, company, jobId, mae))?.contactEmail).toBe("mae@example.com");
    expect((await candidateThread(db, mae, inv!.id))?.contactShared).toBe(true);
    await shortlistCandidate(db, { companyId: company, jobId, userId: mae, addedBy: recruiter });
    const csv = await pipelineCsv(db, company, jobId, recruiter, "https://samepath.test");
    expect(csv?.split("\r\n")[1]).toContain("mae@example.com");
    expect(await setContactShared(db, mae, inv!.id, false)).toMatchObject({
      ok: true,
      shared: false,
    });
    expect((await employerThread(db, company, jobId, mae))?.contactEmail).toBeNull();
    expect(await pipelineCsv(db, company, jobId, recruiter, "")).not.toContain("mae@example.com");
    // Ending the conversation hides it again even if sharing was on.
    await setContactShared(db, mae, inv!.id, true);
    await declineInvite(db, mae, jobId, NOW);
    expect((await employerThread(db, company, jobId, mae))?.contactEmail).toBeNull();
  });

  it("exports a pipeline that spreadsheets can't run as formulas", async () => {
    expect(csvCell("=SUM(A1)")).toBe("'=SUM(A1)");
    expect(csvCell('say "hi", ok')).toBe('"say ""hi"", ok"');
    expect(csvCell(null)).toBe("");
    expect(csvCell(3)).toBe("3");
    const mae = await candidate("mae@example.com", "=Mae Rivera");
    await shortlistCandidate(db, { companyId: company, jobId, userId: mae, addedBy: recruiter });
    const csv = await pipelineCsv(db, company, jobId, recruiter, "https://samepath.test");
    const [head, row] = csv!.split("\r\n");
    expect(head).toContain("Email (shared by candidate)");
    expect(row).toMatch(/^'=Mae R\.,,Shortlisted,100%,dbt; Python; SQL,'=Mae Rivera the engineer,/);
    expect(await pipelineCsv(db, other, jobId, recruiter, "")).toBeNull();
  });

  it("searches everyone open to work and saves searches", async () => {
    const mae = await candidate("mae@example.com", "Mae Rivera", {
      skills: "Python, SQL, dbt",
      locations: "Denver, CO",
    });
    await candidate("ren@example.com", "Ren Abara", {
      skills: "Go, Kafka",
      locations: "Austin, TX",
      remote: "hybrid",
    });
    await candidate("kim@example.com", "Kim Doe", {
      skills: "Python",
      locations: "Remote",
      remote: "remote",
    });
    await candidate("off@example.com", "Otto Off", { skills: "Python", open: false });

    const f = (q: string) => parseTalentFilters(new URLSearchParams(q));
    expect(f("skills=python, SQL&work=bogus&tier=gold&verified=1")).toEqual({
      skills: ["python", "sql"],
      place: "",
      proof: "",
      work: "",
      verified: true,
      tier: "",
    });
    expect(hasFilters(f(""))).toBe(false);
    expect(talentQuery(f("skills=Python&place=Denver&work=remote&verified=1&tier=sprout"))).toBe(
      "skills=python&place=Denver&work=remote&verified=1&tier=sprout",
    );

    const all = await searchTalent(db, company, f(""));
    expect(all.total).toBe(3);
    const py = await searchTalent(db, company, f("skills=Python, SQL"));
    expect(py.results.map((r) => [r.name, r.score])).toEqual([
      ["Mae R.", 100],
      ["Kim D.", 50],
    ]);
    expect(py.results[0]?.otherSkills).toEqual(["dbt"]);
    expect((await searchTalent(db, company, f("place=denver"))).results.map((r) => r.name)).toEqual(
      ["Mae R."],
    );
    expect((await searchTalent(db, company, f("place=remote"))).total).toBe(2);
    expect((await searchTalent(db, company, f("work=hybrid"))).results.map((r) => r.name)).toEqual([
      "Ren A.",
    ]);
    expect((await searchTalent(db, company, f("verified=1"))).total).toBe(0);
    expect((await searchTalent(db, company, f("tier=evergreen"))).total).toBe(0);
    expect(await searchTalent(db, "nope", f(""))).toEqual({ results: [], total: 0 });
    await shortlistCandidate(db, { companyId: company, jobId, userId: mae, addedBy: recruiter });
    expect((await searchTalent(db, company, f("skills=dbt"))).results[0]?.inPipeline).toEqual([
      { jobId, title: "Senior Data Engineer", stage: "shortlisted" },
    ]);

    const save = (name: string, q: string) =>
      saveTalentSearch(
        db,
        { companyId: company, userId: recruiter, name, filters: f(q) },
        new Date(Date.now() + DAY),
      );
    expect(await save("Nothing", "")).toEqual({
      ok: false,
      message: "Add a filter before saving.",
    });
    const saved = await save("  ", "skills=Python");
    if (!saved.ok) throw new Error("expected a saved search");
    let list = await listTalentSearches(db, company, recruiter);
    expect(list).toEqual([
      { id: saved.id, name: "Untitled search", query: "skills=python", fresh: 0 },
    ]);
    // Opening resets the count to "since now"; profiles updated before then don't count.
    await markTalentSearchViewed(db, recruiter, saved.id, new Date(0));
    list = await listTalentSearches(db, company, recruiter);
    expect(list[0]?.fresh).toBe(2);
    await markTalentSearchViewed(db, recruiter, "nope");
    expect(await listTalentSearches(db, "nope", recruiter)).toEqual([]);
    for (let i = 1; i < 10; i++) await save(`S${String(i)}`, "skills=Go");
    expect(await save("Too many", "skills=Go")).toMatchObject({ ok: false });
    expect(await deleteTalentSearch(db, NONE, saved.id)).toBe(false);
    expect(await deleteTalentSearch(db, recruiter, "nope")).toBe(false);
    expect(await deleteTalentSearch(db, recruiter, saved.id)).toBe(true);
  });

  it("records how roles ended and reports on hiring", async () => {
    const mae = await candidate("mae@example.com", "Mae Rivera");
    const ren = await candidate("ren@example.com", "Ren Abara");
    const direct = await job(directSource, 2, { postedAt: new Date(NOW.getTime() - 10 * DAY) });
    const third = await job(source, 3);
    await shortlistCandidate(db, { companyId: company, jobId, userId: mae, addedBy: recruiter });
    await shortlistCandidate(db, {
      companyId: company,
      jobId: direct,
      userId: ren,
      addedBy: recruiter,
    });
    await moveCandidate(db, { companyId: company, jobId: direct, userId: ren, stage: "hired" });

    let report = await hiringReport(db, company, { now: NOW });
    expect(report.awaiting).toEqual([
      { jobId: direct, title: "Senior Data Engineer", hiredInPipeline: 1 },
    ]);

    const record = (job: string, outcome: string, hiredUserId?: string) =>
      recordOutcome(
        db,
        {
          companyId: company,
          jobId: job,
          outcome,
          recordedBy: recruiter,
          ...(hiredUserId ? { hiredUserId } : {}),
        },
        NOW,
      );
    expect(
      await recordOutcome(db, {
        companyId: other,
        jobId,
        outcome: "samepath",
        recordedBy: recruiter,
      }),
    ).toMatchObject({ ok: false });
    expect(await record(jobId, "maybe")).toEqual({
      ok: false,
      message: "Choose how the role ended.",
    });
    expect(await record(jobId, "samepath")).toEqual({
      ok: false,
      message: "Choose who you hired.",
    });
    expect(await record(jobId, "samepath", ren)).toMatchObject({ ok: false });
    expect(await record(jobId, "samepath", mae)).toEqual({ ok: true, closed: false });
    expect(await getOutcome(db, company, jobId)).toMatchObject({
      outcome: "samepath",
      hiredUserId: mae,
      daysToFill: 20,
    });
    expect(await record(direct, "elsewhere")).toEqual({ ok: true, closed: true });
    const [closed] = await db
      .select({ closedAt: jobs.closedAt })
      .from(jobs)
      .where(eq(jobs.id, direct));
    expect(closed?.closedAt).toEqual(NOW);
    expect(await record(third, "not_filled")).toEqual({ ok: true, closed: false });
    expect((await getOutcome(db, company, third))?.daysToFill).toBeNull();
    expect(await getOutcome(db, company, "nope")).toBeNull();

    report = await hiringReport(db, company, { now: NOW });
    expect(report).toMatchObject({
      filled: 2,
      fromSamepath: 1,
      elsewhere: 1,
      notFilled: 1,
      medianDaysToFill: 15,
      awaiting: [],
    });
    expect((await hiringReport(db, company, { now: NOW, jobIds: [jobId] })).filled).toBe(1);
    expect((await hiringReport(db, company, { now: NOW, jobIds: [] })).filled).toBe(0);
    expect((await hiringReport(db, "nope")).filled).toBe(0);
    // Re-recording replaces; clearing removes.
    expect(await record(jobId, "elsewhere")).toMatchObject({ ok: true });
    expect((await getOutcome(db, company, jobId))?.hiredUserId).toBeNull();
    expect(await clearOutcome(db, company, "nope")).toBe(false);
    expect(await clearOutcome(db, company, jobId)).toBe(true);
    expect(await getOutcome(db, company, jobId)).toBeNull();
  });

  it("measures what the public company page shows", async () => {
    expect(await setCompanyAbout(db, company, "x".repeat(1001))).toMatchObject({ ok: false });
    expect(await setCompanyAbout(db, company, "See https://evil.example")).toMatchObject({
      ok: false,
    });
    expect(await setCompanyAbout(db, company, "  We build data tools.  ")).toEqual({ ok: true });
    let facts = await companyFacts(db, company, NOW);
    expect(facts).toEqual({
      about: "We build data tools.",
      payListed: null,
      openRoles: 1,
      replyHours: null,
      hiresThroughSamepath: 0,
    });
    await job(source, 2);
    await job(source, 3);
    expect((await companyFacts(db, company, NOW)).payListed).toBeCloseTo(1 / 3);
    expect(await setCompanyAbout(db, company, "")).toEqual({ ok: true });
    expect((await companyFacts(db, company, NOW)).about).toBeNull();
    expect(await companyFacts(db, "nope")).toMatchObject({ openRoles: 0 });
    expect(await companyFacts(db, NONE)).toMatchObject({ openRoles: 0 });

    // Three conversations: the team replies after 2, 4 and 30 hours (median 4).
    const start = new Date(Date.now() - 10 * DAY);
    for (const [i, hours] of [2, 4, 30].entries()) {
      const id = await candidate(`p${String(i)}@example.com`, `P${String(i)} Person`);
      await invite(id, start);
      await replyInterested(db, id, jobId, "Hello", start);
      await sendEmployerMessage(
        db,
        { companyId: company, jobId, candidateId: id, senderId: recruiter, body: "Hi" },
        new Date(start.getTime() + hours * HOUR),
      );
    }
    const hired = await candidate("h@example.com", "Hana Hire");
    await shortlistCandidate(db, { companyId: company, jobId, userId: hired, addedBy: recruiter });
    await recordOutcome(db, {
      companyId: company,
      jobId,
      outcome: "samepath",
      hiredUserId: hired,
      recordedBy: recruiter,
    });
    facts = await companyFacts(db, company);
    expect(facts).toMatchObject({ replyHours: 4, hiresThroughSamepath: 1 });
  });
});
