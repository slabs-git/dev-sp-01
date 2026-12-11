/**
 * Hiring analytics for FP&A: every number traces back to a need, a budget line and a forecast.
 * Months are calendar months of the need's needed-by date.
 */
import { csvCell } from "@samepath/employers";
import { budgetLines, staffingNeeds, teams, type Db } from "@samepath/db";
import { and, eq, gte, inArray, lt, sql } from "drizzle-orm";
import { seesAllTeams, type PlanningAccess } from "./access.js";
import { FUNDED_STATUSES, monthsFrom, teamCosts } from "./budget.js";
import { listForecasts } from "./forecasts.js";
import { listNeeds, OPEN_STATUSES, type NeedRow } from "./needs.js";

const DAY = 86_400_000;
const r2 = (n: number) => Math.round(n * 100) / 100;

export interface MonthRow {
  month: string;
  teamId: string;
  teamName: string;
  costCenter: string | null;
  /** FTE of every need not withdrawn. */
  needFte: number;
  fundedFte: number;
  filledFte: number;
  /** FP&A's funded FTE on the budget line. */
  budgetFte: number;
  /** Annual cost of confirmed or proposed needs with no funding yet. */
  unfundedCost: number;
}

/** Need vs. funded vs. filled per team and month. */
export async function needByMonth(
  db: Db,
  access: PlanningAccess,
  start: string,
  count = 6,
): Promise<MonthRow[]> {
  const months = monthsFrom(start, count);
  const end = monthsFrom(start, count + 1)[count] ?? start;
  const scope = seesAllTeams(access) ? null : [...access.managed];
  if (scope && !scope.length) return [];
  const [needs, lines, teamRows, costs] = await Promise.all([
    db
      .select({
        teamId: staffingNeeds.teamId,
        month: sql<string>`to_char(date_trunc('month', ${staffingNeeds.neededBy}), 'YYYY-MM-DD')`,
        status: staffingNeeds.status,
        fte: sql<number>`sum(${staffingNeeds.fte})::float`,
      })
      .from(staffingNeeds)
      .where(
        and(
          eq(staffingNeeds.companyId, access.companyId),
          gte(staffingNeeds.neededBy, start),
          lt(staffingNeeds.neededBy, end),
          scope ? inArray(staffingNeeds.teamId, scope) : undefined,
        ),
      )
      .groupBy(
        staffingNeeds.teamId,
        sql`date_trunc('month', ${staffingNeeds.neededBy})`,
        staffingNeeds.status,
      ),
    db
      .select()
      .from(budgetLines)
      .where(
        and(
          eq(budgetLines.companyId, access.companyId),
          gte(budgetLines.month, start),
          lt(budgetLines.month, end),
        ),
      ),
    db
      .select({ id: teams.id, name: teams.name, costCenter: teams.costCenter })
      .from(teams)
      .where(eq(teams.companyId, access.companyId)),
    teamCosts(db, access.companyId),
  ]);
  const rows: MonthRow[] = [];
  for (const t of teamRows) {
    if (scope && !scope.includes(t.id)) continue;
    for (const m of months) {
      const here = needs.filter((n) => n.teamId === t.id && n.month === m);
      const sum = (pred: (s: string) => boolean) =>
        r2(here.filter((n) => pred(n.status)).reduce((s, n) => s + n.fte, 0));
      const line = lines.find((l) => l.teamId === t.id && l.month === m);
      const unfundedFte = sum((s) => s === "proposed" || s === "confirmed");
      const row: MonthRow = {
        month: m,
        teamId: t.id,
        teamName: t.name,
        costCenter: t.costCenter,
        needFte: sum((s) => s !== "withdrawn"),
        fundedFte: sum((s) => (FUNDED_STATUSES as readonly string[]).includes(s)),
        filledFte: sum((s) => s === "filled"),
        budgetFte: line?.fundedFte ?? 0,
        unfundedCost: Math.round(unfundedFte * (line?.costPerFte ?? costs.get(t.id) ?? 0)),
      };
      if (row.needFte || row.budgetFte) rows.push(row);
    }
  }
  return rows;
}

/** The same rows summed across teams, one per month. */
export function totalsByMonth(rows: MonthRow[], months: string[]) {
  return months.map((month) => {
    const here = rows.filter((r) => r.month === month);
    const s = (k: "needFte" | "fundedFte" | "filledFte" | "budgetFte" | "unfundedCost") =>
      r2(here.reduce((n, r) => n + r[k], 0));
    return {
      month,
      needFte: s("needFte"),
      fundedFte: s("fundedFte"),
      filledFte: s("filledFte"),
      budgetFte: s("budgetFte"),
      unfundedCost: s("unfundedCost"),
    };
  });
}

export interface FillTime {
  roleFamily: string;
  filled: number;
  /** Days from confirmed to filled. */
  confirmToFill: number | null;
  /** Days from vetted to filled: how early a need must be vetted to land on time. */
  vetToFill: number | null;
  /** Share filled on or before the needed-by date, 0 to 100. */
  onTime: number | null;
}

const days = (a: Date | null, b: Date | null) =>
  a && b ? Math.max(0, (b.getTime() - a.getTime()) / DAY) : null;
const avg = (xs: (number | null)[]) => {
  const v = xs.filter((x): x is number => x !== null);
  return v.length ? Math.round(v.reduce((s, x) => s + x, 0) / v.length) : null;
};

export function fillTimes(needs: NeedRow[]): FillTime[] {
  const filled = needs.filter((n) => n.status === "filled");
  const families = [...new Set(filled.map((n) => n.roleFamily))].sort();
  return families.map((roleFamily) => {
    const f = filled.filter((n) => n.roleFamily === roleFamily);
    const onTime = f.filter(
      (n) => n.filledAt && n.filledAt.toISOString().slice(0, 10) <= n.neededBy,
    ).length;
    return {
      roleFamily,
      filled: f.length,
      confirmToFill: avg(f.map((n) => days(n.confirmedAt, n.filledAt))),
      vetToFill: avg(f.map((n) => days(n.vettedAt, n.filledAt))),
      onTime: f.length ? Math.round((onTime / f.length) * 100) : null,
    };
  });
}

export interface LateNeed {
  id: string;
  title: string;
  teamName: string;
  daysLate: number;
  fte: number;
  /** What the open seat has cost so far, at the team's loaded cost. */
  cost: number | null;
}

/** Open needs past their needed-by date and what the vacancy has cost so far. */
export async function hiringLag(
  db: Db,
  access: PlanningAccess,
  needs: NeedRow[],
  now = new Date(),
): Promise<{ needs: LateNeed[]; total: number }> {
  const costs = await teamCosts(db, access.companyId);
  const today = now.toISOString().slice(0, 10);
  const late = needs
    .filter((n) => (OPEN_STATUSES as readonly string[]).includes(n.status) && n.neededBy < today)
    .map((n) => {
      const daysLate = Math.floor((Date.parse(today) - Date.parse(n.neededBy)) / DAY);
      const c = costs.get(n.teamId);
      return {
        id: n.id,
        title: n.title,
        teamName: n.teamName,
        daysLate,
        fte: n.fte,
        cost: c === undefined ? null : Math.round((c / 365) * daysLate * n.fte),
      };
    })
    .sort((a, b) => b.daysLate - a.daysLate);
  return { needs: late, total: late.reduce((s, n) => s + (n.cost ?? 0), 0) };
}

export interface Scenario {
  change: number;
  /** Required FTE at each forecast's peak month, before and after the change. */
  baseFte: number;
  scenarioFte: number;
  /** Extra hires the change would call for, across forecasts. */
  extraHires: number;
  extraAnnualCost: number;
}

/** If every forecast's volume moved by `change` (0.1 = +10%), how would need and cost move? */
export async function volumeScenario(db: Db, companyId: string, change: number): Promise<Scenario> {
  const [base, moved, costs] = await Promise.all([
    listForecasts(db, companyId, 0),
    listForecasts(db, companyId, change),
    teamCosts(db, companyId),
  ]);
  const peak = (fs: typeof base) =>
    r2(fs.reduce((s, f) => s + f.months.reduce((m, x) => Math.max(m, x.requiredFte), 0), 0));
  let extraHires = 0;
  let extraAnnualCost = 0;
  moved.forEach((f, i) => {
    const before = base[i]?.months.reduce((m, x) => Math.max(m, x.toHire), 0) ?? 0;
    const after = f.months.reduce((m, x) => Math.max(m, x.toHire), 0);
    extraHires += after - before;
    extraAnnualCost += (after - before) * (costs.get(f.teamId) ?? 0);
  });
  return {
    change,
    baseFte: peak(base),
    scenarioFte: peak(moved),
    extraHires,
    extraAnnualCost: Math.round(extraAnnualCost),
  };
}

/** Monthly rows by cost center, in the shape FP&A models take. */
export function analyticsCsv(rows: MonthRow[]): string {
  const head = [
    "cost_center",
    "team",
    "month",
    "need_fte",
    "funded_fte",
    "filled_fte",
    "budget_fte",
    "unfunded_annual_cost_usd",
  ];
  const lines = [...rows]
    .sort(
      (a, b) =>
        (a.costCenter ?? a.teamName).localeCompare(b.costCenter ?? b.teamName) ||
        a.month.localeCompare(b.month),
    )
    .map((r) =>
      [
        r.costCenter ?? "",
        r.teamName,
        r.month.slice(0, 7),
        r.needFte,
        r.fundedFte,
        r.filledFte,
        r.budgetFte,
        r.unfundedCost,
      ]
        .map((v) => csvCell(String(v)))
        .join(","),
    );
  return [head.join(","), ...lines].join("\n") + "\n";
}

/** Everything the analytics page shows, in one call. */
export async function analytics(
  db: Db,
  access: PlanningAccess,
  start: string,
  count = 6,
  now = new Date(),
) {
  const [rows, needs] = await Promise.all([
    needByMonth(db, access, start, count),
    listNeeds(db, access),
  ]);
  const months = monthsFrom(start, count);
  return {
    months,
    rows,
    totals: totalsByMonth(rows, months),
    fillTimes: fillTimes(needs),
    lag: await hiringLag(db, access, needs, now),
    unfunded: needs.filter((n) => n.status === "confirmed" || n.status === "proposed"),
  };
}
