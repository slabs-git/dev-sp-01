import {
  companies,
  companyMembers,
  jobCollaborators,
  jobOutcomes,
  jobs,
  pipelineEntries,
  sources,
  staffingNeeds,
  users,
} from "@samepath/db";
import { createTestDb } from "@samepath/db/testing";
import { addBlock, updateProfile } from "@samepath/members";
import { eq, sql } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import {
  addTeamManager,
  analytics,
  analyticsCsv,
  budgetGrid,
  can,
  createNeed,
  deleteForecast,
  deleteTeam,
  fundingQueue,
  getForecast,
  getNeed,
  getTeam,
  importBudget,
  linkableRoles,
  linkRole,
  listForecasts,
  listNeeds,
  listTeams,
  MIN_SUPPLY,
  monthStart,
  needForRole,
  nextStep,
  openNeedFte,
  parseBudgetCsv,
  parseCsv,
  parseMonth,
  parsePeriods,
  periodsText,
  planningAccess,
  proposeNeedFromForecast,
  removeTeamManager,
  saveForecast,
  saveTeam,
  seesTeam,
  setBudgetLine,
  stepNeed,
  supplyFor,
  syncNeedFromRole,
  teamManagerIds,
  updateNeed,
  volumeScenario,
  waitingOn,
  whoActsNext,
  type PlanningAccess,
} from "../src/index.js";

const url = process.env.DATABASE_URL;
if (!url && process.env.CI) throw new Error("DATABASE_URL must be set in CI");
const testDb = url ? await createTestDb("planning") : undefined;
afterAll(() => testDb?.close());

const NOW = new Date("2026-12-11T12:00:00Z");
const NONE = "00000000-0000-4000-8000-000000000000";

describe("csv and months", () => {
  it("parses quoted CSV cells", () => {
    expect(parseCsv('a,b\n"x, y","say ""hi"""\r\n\n1,2')).toEqual([
      ["a", "b"],
      ["x, y", 'say "hi"'],
      ["1", "2"],
    ]);
  });

  it("reads the month formats FP&A sheets use", () => {
    expect(parseMonth("2027-01")).toBe("2027-01-01");
    expect(parseMonth("2027-3-15")).toBe("2027-03-01");
    expect(parseMonth("02/2027")).toBe("2027-02-01");
    expect(parseMonth("Sep 2027")).toBe("2027-09-01");
    expect(parseMonth("September 2027")).toBe("2027-09-01");
    expect(parseMonth("2027-13")).toBeNull();
    expect(parseMonth("Foo 2027")).toBeNull();
    expect(parseMonth("soon")).toBeNull();
    expect(monthStart(NOW)).toBe("2026-12-01");
  });

  it("reports budget rows it can't read", () => {
    expect(parseBudgetCsv("").errors[0]).toMatch(/empty/);
    expect(parseBudgetCsv("team,month\nA,2027-01").errors[0]).toMatch(/Missing: fundedFte/);
    const { rows, errors } = parseBudgetCsv(
      [
        "Cost center,Month,Funded FTE,Loaded cost",
        'CC-100,2027-01,12,"$95,000"',
        ",2027-01,1,1",
        "CC-100,someday,1,1",
        "CC-100,2027-02,lots,1",
        "CC-100,2027-02,1,free",
      ].join("\n"),
    );
    expect(rows).toEqual([
      { team: "CC-100", month: "2027-01-01", fundedFte: 12, costPerFte: 95000 },
    ]);
    expect(errors).toHaveLength(4);
  });

  it("reads forecast periods and writes them back", () => {
    const { periods, errors } = parsePeriods("2027-02, 1200\n2027-01, 1000, 9\n2027-01, 5\nnope");
    expect(errors).toEqual(["Line 4: write it as 2027-01, 1200."]);
    expect(periods.map((p) => p.month)).toEqual(["2027-01-01", "2027-02-01"]);
    expect(periodsText(periods)).toBe("2027-01, 1000, 9\n2027-02, 1200");
    expect(parsePeriods("2027-01, 10, x").errors).toHaveLength(1);
  });
});

describe.skipIf(!testDb)("planning", () => {
  const db = testDb!.db;
  let company: string;
  let other: string;
  let source: string;
  let support: string;
  let claims: string;
  const ids: Record<string, string> = {};
  const acc: Record<string, PlanningAccess> = {};

  const user = async (email: string, name: string) => {
    const [u] = await db.insert(users).values({ email, name, emailVerified: NOW }).returning();
    return u!.id;
  };
  const access = async (who: string, companyId = company) =>
    (await planningAccess(db, ids[who]!, companyId))!;
  const role = async (n: number, title: string) => {
    const [j] = await db
      .insert(jobs)
      .values({
        companyId: company,
        sourceId: source,
        externalId: String(n),
        title,
        normalizedTitle: title.toLowerCase(),
        descriptionHtml: "",
        descriptionText: "x",
        fingerprint: `fp-${String(n)}`,
        applyUrl: `https://example.com/${String(n)}`,
      })
      .returning();
    return j!.id;
  };
  const need = (over: Record<string, unknown> = {}) => ({
    teamId: support,
    title: "Support Specialist",
    roleFamily: "Support",
    level: "mid" as const,
    skills: "Zendesk, SQL",
    fte: 2,
    neededBy: "2027-02-15",
    location: "Austin, TX",
    remoteType: "hybrid" as const,
    salaryMin: "60000",
    salaryMax: "75000",
    reason: "Ticket volume up 30%",
    ...over,
  });

  beforeEach(async () => {
    await db.execute(sql`truncate users, companies, sources, jobs cascade`);
    const [c, o] = await db
      .insert(companies)
      .values([
        { name: "Fernwood", domain: "fernwood.example" },
        { name: "Other", domain: "other.example" },
      ])
      .returning();
    company = c!.id;
    other = o!.id;
    const [s] = await db
      .insert(sources)
      .values({ kind: "direct", name: "direct:fernwood.example", companyId: company })
      .returning();
    source = s!.id;
    for (const [k, r] of [
      ["owner", "owner"],
      ["manager", "hiring_manager"],
      ["finance", "finance"],
      ["recruiter", "recruiter"],
      ["planner", "planner"],
      ["outsider", "hiring_manager"],
    ] as const) {
      ids[k] = await user(`${k}@fernwood.example`, k[0]!.toUpperCase() + k.slice(1));
      await db
        .insert(companyMembers)
        .values({ companyId: k === "outsider" ? other : company, userId: ids[k], role: r });
    }
    const t1 = await saveTeam(db, company, {
      name: "Customer Support",
      costCenter: "CC-100",
      location: "Austin, TX",
      headcount: 10,
    });
    const t2 = await saveTeam(db, company, { name: "Claims", headcount: "4" });
    if (!t1.ok || !t2.ok) throw new Error("team setup failed");
    support = t1.id;
    claims = t2.id;
    expect(await addTeamManager(db, company, support, ids.manager!)).toBe(true);
    for (const k of ["owner", "manager", "finance", "recruiter", "planner"])
      acc[k] = await access(k);
  });

  it("scopes access by role and managed team", async () => {
    expect(await planningAccess(db, ids.outsider!, company)).toBeNull();
    expect(await planningAccess(db, "bad", company)).toBeNull();
    expect(seesTeam(acc.manager!, support)).toBe(true);
    expect(seesTeam(acc.manager!, claims)).toBe(false);
    expect(seesTeam(acc.finance!, claims)).toBe(true);
    expect(can.manageTeams(acc.recruiter!)).toBe(true);
    expect(can.manageTeams(acc.finance!)).toBe(false);
    expect(can.analytics(acc.planner!)).toBe(true);
    expect(can.analytics(acc.manager!)).toBe(false);
    expect(can.budget(acc.owner!)).toBe(true);
  });

  it("manages teams and their managers", async () => {
    const teams = await listTeams(db, company);
    expect(teams.map((t) => t.name)).toEqual(["Claims", "Customer Support"]);
    expect(teams[1]!.managers).toEqual([{ userId: ids.manager, name: "Manager" }]);
    expect(await listTeams(db, "bad")).toEqual([]);
    expect(await saveTeam(db, company, { name: "claims", headcount: 1 })).toMatchObject({
      ok: false,
      field: "name",
    });
    expect(await saveTeam(db, company, { name: "x", headcount: 1 })).toMatchObject({ ok: false });
    expect(await saveTeam(db, company, { name: "Claims Ops", headcount: 6 }, claims)).toEqual({
      ok: true,
      id: claims,
    });
    expect((await getTeam(db, company, claims))?.headcount).toBe(6);
    expect(await getTeam(db, company, "bad")).toBeNull();
    expect(await saveTeam(db, other, { name: "Nope", headcount: 1 }, claims)).toMatchObject({
      ok: false,
    });
    expect(await addTeamManager(db, company, support, ids.outsider!)).toBe(false);
    expect(await addTeamManager(db, company, support, "bad")).toBe(false);
    expect(await teamManagerIds(db, support)).toEqual([ids.manager]);
    expect(await removeTeamManager(db, company, support, ids.manager!)).toBe(true);
    expect(await removeTeamManager(db, company, support, "bad")).toBe(false);
    expect(await deleteTeam(db, company, claims)).toBe(true);
    expect(await deleteTeam(db, company, "bad")).toBe(false);
  });

  it("runs a need from manager to filled", async () => {
    // Manager states a need: confirmed straight away.
    const created = await createNeed(db, acc.manager!, need(), { now: NOW });
    if (!created.ok) throw new Error(created.message);
    expect(await deleteTeam(db, company, support)).toBe(false);
    let n = (await getNeed(db, acc.manager!, created.id))!;
    expect(n.status).toBe("confirmed");
    expect(n.skills).toEqual(["Zendesk", "SQL"]);
    expect(n.salaryMin).toBe(60000);
    expect(nextStep(acc.finance!, n)).toBe("fund");
    expect(nextStep(acc.manager!, n)).toBeNull();
    expect(await whoActsNext(db, company, n)).toEqual([ids.finance]);
    expect(waitingOn(acc.finance!, await listNeeds(db, acc.finance!))).toHaveLength(1);

    // Finance funds it against the team's line for February.
    await setBudgetLine(db, company, {
      teamId: support,
      month: "2027-02",
      fundedFte: 12,
      costPerFte: 90000,
    });
    const queue = await fundingQueue(db, acc.finance!);
    expect(queue[0]).toMatchObject({ annualCost: 180000, headroom: 12 });
    expect(await stepNeed(db, acc.manager!, n.id, "fund")).toMatchObject({ ok: false });
    expect(await stepNeed(db, acc.finance!, n.id, "defer")).toMatchObject({ ok: false });
    expect(
      await stepNeed(db, acc.finance!, n.id, "defer", { note: "Wait for Q1 close", now: NOW }),
    ).toEqual({
      ok: true,
      status: "confirmed",
    });
    expect(await stepNeed(db, acc.finance!, n.id, "fund", { now: NOW })).toEqual({
      ok: true,
      status: "funded",
    });
    n = (await getNeed(db, acc.finance!, n.id))!;
    expect(n.budget).toMatchObject({ month: "2027-02-01", fundedFte: 12 });
    expect(await whoActsNext(db, company, n)).toEqual([ids.recruiter]);
    const grid = await budgetGrid(db, company, "2027-01-01", 3);
    expect(grid.teams.find((t) => t.id === support)!.cells[1]).toMatchObject({
      fundedFte: 12,
      committedFte: 2,
    });

    // Recruiter vets it, then opens a role for it.
    expect(await stepNeed(db, acc.finance!, n.id, "vet")).toMatchObject({ ok: false });
    expect(await stepNeed(db, acc.recruiter!, n.id, "vet", { now: NOW })).toEqual({
      ok: true,
      status: "vetted",
    });
    expect(nextStep(acc.recruiter!, { ...n, status: "vetted" })).toBe("publish");
    const jobId = await role(1, "Support Specialist");
    expect((await linkableRoles(db, company)).map((r) => r.id)).toContain(jobId);
    expect(await linkRole(db, acc.finance!, n.id, jobId)).toMatchObject({ ok: false });
    expect(await linkRole(db, acc.recruiter!, n.id, "bad")).toMatchObject({ ok: false });
    expect(await linkRole(db, acc.recruiter!, n.id, NONE)).toMatchObject({ ok: false });
    expect(await linkRole(db, acc.recruiter!, n.id, jobId, NOW)).toEqual({
      ok: true,
      status: "in_recruiting",
    });
    expect(await needForRole(db, company, jobId)).toMatchObject({ id: n.id });
    expect(await needForRole(db, company, "bad")).toBeNull();
    const seats = await db.select().from(jobCollaborators).where(eq(jobCollaborators.jobId, jobId));
    expect(seats.map((s) => s.userId)).toEqual([ids.manager]);

    // Changes after handoff are logged.
    expect(
      await updateNeed(
        db,
        acc.manager!,
        n.id,
        need({ fte: 3, title: "Support Specialist II" }),
        "More volume",
        // After every earlier event, including the steps above that ran on the real clock.
        new Date(Math.max(Date.now(), NOW.getTime()) + 1000),
      ),
    ).toEqual({ ok: true, id: n.id });
    n = (await getNeed(db, acc.manager!, n.id))!;
    expect(n.events[0]).toMatchObject({ action: "edited", note: "More volume" });
    expect(Object.keys(n.events[0]!.changes!).sort()).toEqual(["fte", "title"]);

    // Two hires through the pipeline and one elsewhere fill an FTE of 3.
    const hire = async (email: string) =>
      db.insert(pipelineEntries).values({
        jobId,
        companyId: company,
        userId: await user(email, email),
        stage: "hired",
      });
    await hire("a@x.example");
    expect(await syncNeedFromRole(db, jobId, ids.recruiter!, NOW)).toBeNull();
    await hire("b@x.example");
    const second = await role(2, "Support Specialist (2)");
    expect(await linkRole(db, acc.recruiter!, n.id, second, NOW)).toMatchObject({ ok: true });
    await db
      .insert(jobOutcomes)
      .values({ jobId: second, companyId: company, outcome: "elsewhere" });
    expect(await syncNeedFromRole(db, second, ids.recruiter!, NOW)).toBe(n.id);
    expect(await syncNeedFromRole(db, second, ids.recruiter!, NOW)).toBeNull();
    expect(await syncNeedFromRole(db, "bad", null)).toBeNull();
    n = (await getNeed(db, acc.owner!, n.id))!;
    expect(n).toMatchObject({ status: "filled", hires: 3 });
    expect(n.roles).toHaveLength(2);
    expect(await whoActsNext(db, company, n)).toEqual([]);
    expect(await updateNeed(db, acc.manager!, n.id, need())).toMatchObject({ ok: false });
    expect(await stepNeed(db, acc.manager!, n.id, "withdraw", { note: "x" })).toMatchObject({
      ok: false,
    });
  });

  it("checks each step's rules", async () => {
    const proposed = await createNeed(db, acc.recruiter!, need({ teamId: claims }));
    if (!proposed.ok) throw new Error(proposed.message);
    const id = proposed.id;
    expect((await getNeed(db, acc.owner!, id))!.status).toBe("proposed");
    expect(await getNeed(db, acc.manager!, id)).toBeNull();
    expect(await getNeed(db, acc.owner!, "bad")).toBeNull();
    expect(await whoActsNext(db, company, { status: "proposed", teamId: claims })).toEqual([]);
    expect(await stepNeed(db, acc.owner!, NONE, "confirm")).toMatchObject({ ok: false });
    expect(await stepNeed(db, acc.manager!, id, "confirm")).toMatchObject({ ok: false });
    expect(await stepNeed(db, acc.finance!, id, "fund")).toMatchObject({ ok: false });
    expect(await stepNeed(db, acc.owner!, id, "defer", { note: "x" })).toMatchObject({ ok: false });
    expect(await stepNeed(db, acc.owner!, id, "vet")).toMatchObject({ ok: false });
    expect(await stepNeed(db, acc.owner!, id, "fill")).toMatchObject({ ok: false });
    expect(await stepNeed(db, acc.owner!, id, "reopen")).toMatchObject({ ok: false });
    expect(await linkRole(db, acc.owner!, id, NONE)).toMatchObject({ ok: false });
    expect(await linkRole(db, acc.owner!, NONE, NONE)).toMatchObject({ ok: false });
    expect(await stepNeed(db, acc.recruiter!, id, "confirm")).toMatchObject({ ok: false });
    expect(await stepNeed(db, acc.owner!, id, "confirm")).toEqual({
      ok: true,
      status: "confirmed",
    });
    // Funding with no budget line still works; FP&A decides.
    expect(await stepNeed(db, acc.owner!, id, "fund", { budgetLineId: NONE })).toMatchObject({
      ok: true,
    });
    expect(await stepNeed(db, acc.recruiter!, id, "withdraw", { note: "x" })).toMatchObject({
      ok: false,
    });
    expect(await stepNeed(db, acc.finance!, id, "withdraw")).toMatchObject({ ok: false });
    expect(await stepNeed(db, acc.finance!, id, "withdraw", { note: "Budget cut" })).toEqual({
      ok: true,
      status: "withdrawn",
    });
    expect(await stepNeed(db, acc.finance!, id, "reopen")).toMatchObject({ ok: false });
    expect(await stepNeed(db, acc.owner!, id, "reopen")).toEqual({ ok: true, status: "proposed" });

    // Validation and scope.
    expect(await createNeed(db, acc.manager!, need({ teamId: claims }))).toMatchObject({
      ok: false,
      field: "teamId",
    });
    expect(await createNeed(db, acc.manager!, need({ teamId: NONE }))).toMatchObject({
      ok: false,
      field: "teamId",
    });
    expect(await createNeed(db, acc.manager!, need({ fte: 0 }))).toMatchObject({
      ok: false,
      field: "fte",
    });
    expect(await createNeed(db, acc.manager!, need({ salaryMax: "1" }))).toMatchObject({
      ok: false,
      field: "salaryMax",
    });
    expect(await updateNeed(db, acc.manager!, NONE, need())).toMatchObject({ ok: false });
    expect(await updateNeed(db, acc.owner!, id, need({ fte: -1 }))).toMatchObject({ ok: false });
    expect(
      await updateNeed(db, acc.owner!, id, need({ teamId: claims, skills: ["Zendesk", "SQL"] })),
    ).toEqual({
      ok: true,
      id,
    });
    expect(
      await updateNeed(db, acc.owner!, id, need({ teamId: claims, skills: ["Zendesk", "SQL"] })),
    ).toEqual({
      ok: true,
      id,
    });
    const filtered = await listNeeds(db, acc.owner!, { status: "open", teamId: claims });
    expect(filtered).toHaveLength(1);
    expect(await listNeeds(db, acc.owner!, { status: "filled" })).toHaveLength(0);
    await removeTeamManager(db, company, support, ids.manager!);
    expect(await listNeeds(db, await access("manager"))).toEqual([]);
    expect(await openNeedFte(db, claims)).toBe(2);
  });

  it("imports FP&A budgets by team name or cost center", async () => {
    const result = await importBudget(
      db,
      company,
      "team,month,funded_fte,cost_per_fte\nCC-100,2027-01,11,88000\nclaims,2027-01,5,70000\nLegal,2027-01,1,1\nCC-100,2027-01,12,90000\n",
    );
    expect(result.saved).toBe(3);
    expect(result.errors).toEqual([
      "No team called “Legal”. Add it on the Teams page, then import again.",
    ]);
    expect(await importBudget(db, company, "nope")).toMatchObject({ saved: 0 });
    const grid = await budgetGrid(db, company, "2027-01-01", 2);
    expect(grid.months).toEqual(["2027-01-01", "2027-02-01"]);
    expect(grid.teams.find((t) => t.id === support)!.cells[0]).toMatchObject({
      fundedFte: 12,
      costPerFte: 90000,
    });
    expect(
      await setBudgetLine(db, company, {
        teamId: "bad",
        month: "2027-01",
        fundedFte: 1,
        costPerFte: 1,
      }),
    ).toBeNull();
    expect(
      await setBudgetLine(db, other, {
        teamId: support,
        month: "2027-01",
        fundedFte: 1,
        costPerFte: 1,
      }),
    ).toBeNull();
    expect(await fundingQueue(db, acc.finance!)).toEqual([]);
    await createNeed(db, acc.manager!, need({ neededBy: "2027-05-01" }));
    expect((await fundingQueue(db, acc.finance!))[0]).toMatchObject({
      annualCost: 180000,
      headroom: null,
    });
  });

  it("turns a WFM forecast into a proposed need", async () => {
    const input = {
      teamId: claims,
      name: "Auto claims",
      workType: "back_office" as const,
      driver: "claims",
      roleFamily: "Claims Processor",
      hoursPerUnit: "0.5",
      shrinkage: "25",
      paidHours: "160",
      periods: "2027-01, 1200, 5\n2027-02, 1500",
    };
    expect(await saveForecast(db, acc.manager!, input)).toMatchObject({ ok: false });
    expect(await saveForecast(db, acc.planner!, { ...input, shrinkage: "95" })).toMatchObject({
      ok: false,
      field: "shrinkage",
    });
    expect(await saveForecast(db, acc.planner!, { ...input, periods: "" })).toMatchObject({
      ok: false,
      field: "periods",
    });
    expect(await saveForecast(db, acc.planner!, { ...input, periods: "soon" })).toMatchObject({
      ok: false,
      field: "periods",
    });
    expect(await saveForecast(db, acc.planner!, { ...input, teamId: NONE })).toMatchObject({
      ok: false,
      field: "teamId",
    });
    const saved = await saveForecast(db, acc.planner!, input, undefined, NOW);
    if (!saved.ok) throw new Error(saved.message);
    let f = (await getForecast(db, company, saved.id))!;
    // 1,500 claims x 0.5 h / (160 x 0.75) = 6.25 FTE against 4 on the team.
    expect(f.months.map((m) => m.requiredFte)).toEqual([5, 6.25]);
    expect(f.months[1]).toMatchObject({ gap: 2.25, toHire: 2 });
    expect(f.accuracy).toBe(0);
    expect(f.shrinkage).toBe(25);
    expect(await getForecast(db, company, "bad")).toBeNull();

    expect(await proposeNeedFromForecast(db, acc.manager!, saved.id)).toMatchObject({ ok: false });
    expect(await proposeNeedFromForecast(db, acc.planner!, NONE)).toMatchObject({ ok: false });
    const proposed = await proposeNeedFromForecast(db, acc.planner!, saved.id, NOW);
    if (!proposed.ok) throw new Error(proposed.message);
    const n = (await getNeed(db, acc.planner!, proposed.id))!;
    expect(n).toMatchObject({
      status: "proposed",
      fte: 2,
      neededBy: "2027-01-01",
      forecastId: saved.id,
    });
    expect(n.reason).toMatch(/Auto claims/);
    // Needs already open count against the gap.
    f = (await getForecast(db, company, saved.id))!;
    expect(f.openNeedFte).toBe(2);
    expect(await proposeNeedFromForecast(db, acc.planner!, saved.id)).toMatchObject({
      ok: false,
      field: "forecast",
    });

    expect(
      await saveForecast(db, acc.planner!, { ...input, name: "Auto claims v2" }, saved.id),
    ).toEqual({
      ok: true,
      id: saved.id,
    });
    expect(await saveForecast(db, acc.planner!, input, NONE)).toMatchObject({ ok: false });
    expect((await listForecasts(db, company)).map((x) => x.name)).toEqual(["Auto claims v2"]);
    expect(await listForecasts(db, "bad")).toEqual([]);
    const scenario = await volumeScenario(db, company, 0.5);
    expect(scenario.scenarioFte).toBeGreaterThan(scenario.baseFte);
    expect(scenario.extraHires).toBeGreaterThan(0);
    expect(await deleteForecast(db, acc.manager!, saved.id)).toBe(false);
    expect(await deleteForecast(db, acc.planner!, saved.id)).toBe(true);
  });

  it("reports need vs funded vs filled, fill times and lag", async () => {
    await setBudgetLine(db, company, {
      teamId: support,
      month: "2026-11",
      fundedFte: 10,
      costPerFte: 73000,
    });
    const a = await createNeed(db, acc.manager!, need({ neededBy: "2026-11-15", fte: 1 }), {
      now: new Date("2026-10-01T00:00:00Z"),
    });
    const b = await createNeed(db, acc.manager!, need({ neededBy: "2026-11-20", fte: 2 }));
    if (!a.ok || !b.ok) throw new Error("setup");
    await stepNeed(db, acc.finance!, a.id, "fund", { now: new Date("2026-10-02T00:00:00Z") });
    await stepNeed(db, acc.recruiter!, a.id, "vet", { now: new Date("2026-10-03T00:00:00Z") });
    await db
      .update(staffingNeeds)
      .set({ status: "filled", filledAt: new Date("2026-11-10T00:00:00Z") })
      .where(eq(staffingNeeds.id, a.id));
    const report = await analytics(db, acc.finance!, "2026-11-01", 2, NOW);
    expect(report.totals[0]).toMatchObject({
      needFte: 3,
      fundedFte: 1,
      filledFte: 1,
      budgetFte: 10,
      unfundedCost: 146000,
    });
    expect(report.fillTimes).toEqual([
      { roleFamily: "Support", filled: 1, confirmToFill: 40, vetToFill: 38, onTime: 100 },
    ]);
    expect(report.lag.needs[0]).toMatchObject({ daysLate: 21, fte: 2, cost: 8400 });
    expect(report.unfunded).toHaveLength(1);
    const csv = analyticsCsv(report.rows);
    expect(csv.split("\n")[0]).toMatch(/^cost_center,team,month/);
    expect(csv).toContain("CC-100,Customer Support,2026-11,3,1,1,10,146000");
    // A manager sees only their teams; one without teams sees nothing.
    expect((await analytics(db, acc.manager!, "2026-11-01", 1)).rows).toHaveLength(1);
    await removeTeamManager(db, company, support, ids.manager!);
    expect((await analytics(db, await access("manager"), "2026-11-01", 1)).rows).toEqual([]);
  });

  it("shows seeker supply only as a count above the minimum", async () => {
    const seeker = async (i: number) => {
      const id = await user(`s${String(i)}@seek.example`, `Seeker ${String(i)}`);
      await updateProfile(db, id, {
        headline: "Support",
        salaryFloor: "",
        visibleToRecruiters: true,
        remotePref: "hybrid",
        locations: "Austin",
      });
      await addBlock(db, id, {
        title: "Support Lead",
        org: "Acme",
        outcomes: "CSAT up",
        skills: "Zendesk",
      });
    };
    await seeker(1);
    const few = await supplyFor(db, company, {
      skills: ["Zendesk"],
      location: "Austin, TX",
      remoteType: "hybrid",
    });
    expect(few).toMatchObject({ count: null, place: "Austin" });
    for (let i = 2; i <= MIN_SUPPLY; i++) await seeker(i);
    const many = await supplyFor(db, company, {
      skills: ["Zendesk"],
      location: "Austin",
      remoteType: "onsite",
    });
    expect(many.count).toBe(MIN_SUPPLY);
  });
});
