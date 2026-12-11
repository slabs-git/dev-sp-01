/**
 * FP&A's side: funded headcount by team and month, imported from the CSV FP&A already keeps, and
 * the queue of confirmed needs waiting for money.
 */
import { budgetLines, staffingNeeds, teams, type Db } from "@samepath/db";
import { and, asc, eq, gte, inArray, lt, sql } from "drizzle-orm";
import { isUuid, type PlanningAccess } from "./access.js";
import { listNeeds, type NeedRow } from "./needs.js";

/** Statuses that hold funding. */
export const FUNDED_STATUSES = ["funded", "vetted", "in_recruiting", "filled"] as const;

/** Splits CSV text into rows, handling quoted cells with commas, quotes and line breaks. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text.charAt(i);
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") {
      row.push(cell);
      cell = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else cell += c;
  }
  if (cell || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => c.trim()));
}

export interface BudgetCsvRow {
  /** Team name or cost center, as written. */
  team: string;
  month: string;
  fundedFte: number;
  costPerFte: number;
}

const HEADERS = {
  team: ["team", "cost center", "cost_center", "costcenter", "department"],
  month: ["month", "period"],
  fundedFte: ["funded fte", "funded_fte", "fte", "headcount", "funded headcount"],
  costPerFte: ["cost per fte", "cost_per_fte", "loaded cost", "loaded_cost", "cost"],
} as const;

/** Accepts 2027-01, 2027-01-15, 01/2027 or Jan 2027, returning the first of the month. */
export function parseMonth(raw: string): string | null {
  const s = raw.trim();
  let m = /^(\d{4})-(\d{1,2})(?:-\d{1,2})?$/.exec(s);
  if (m) return monthOf(Number(m[1]), Number(m[2]));
  m = /^(\d{1,2})\/(\d{4})$/.exec(s);
  if (m) return monthOf(Number(m[2]), Number(m[1]));
  m = /^([A-Za-z]{3})[a-z]*\.?\s+(\d{4})$/.exec(s);
  if (m) {
    const idx = "janfebmaraprmayjunjulaugsepoctnovdec".indexOf((m[1] ?? "").toLowerCase());
    if (idx >= 0 && idx % 3 === 0) return monthOf(Number(m[2]), idx / 3 + 1);
  }
  return null;
}

const monthOf = (y: number, mo: number) =>
  mo >= 1 && mo <= 12 && y >= 2000 && y <= 2100
    ? `${String(y)}-${String(mo).padStart(2, "0")}-01`
    : null;

const num = (raw: string) => {
  const n = Number(raw.replace(/[$,\s]/g, ""));
  return Number.isFinite(n) ? n : NaN;
};

/** Reads FP&A's budget CSV: a header row naming team, month, funded FTE and cost per FTE. */
export function parseBudgetCsv(text: string): { rows: BudgetCsvRow[]; errors: string[] } {
  const [head, ...body] = parseCsv(text);
  if (!head) return { rows: [], errors: ["The file is empty."] };
  const names = head.map((h) => h.trim().toLowerCase());
  const col = (k: keyof typeof HEADERS) =>
    names.findIndex((n) => (HEADERS[k] as readonly string[]).includes(n));
  const idx = {
    team: col("team"),
    month: col("month"),
    fundedFte: col("fundedFte"),
    costPerFte: col("costPerFte"),
  };
  const missing = Object.entries(idx)
    .filter(([, i]) => i < 0)
    .map(([k]) => k);
  if (missing.length)
    return {
      rows: [],
      errors: [
        "The first row needs these columns: team, month, funded_fte, cost_per_fte. " +
          `Missing: ${missing.join(", ")}.`,
      ],
    };
  const rows: BudgetCsvRow[] = [];
  const errors: string[] = [];
  body.slice(0, 5000).forEach((r, i) => {
    const line = i + 2;
    const team = (r[idx.team] ?? "").trim();
    const month = parseMonth(r[idx.month] ?? "");
    const fundedFte = num(r[idx.fundedFte] ?? "");
    const costPerFte = num(r[idx.costPerFte] ?? "");
    if (!team) errors.push(`Row ${String(line)}: no team.`);
    else if (!month) errors.push(`Row ${String(line)}: month should look like 2027-01.`);
    else if (!(fundedFte >= 0) || fundedFte > 100_000)
      errors.push(`Row ${String(line)}: funded FTE should be a number.`);
    else if (!(costPerFte >= 0) || costPerFte > 10_000_000)
      errors.push(`Row ${String(line)}: cost per FTE should be a number.`);
    else rows.push({ team, month, fundedFte, costPerFte: Math.round(costPerFte) });
  });
  return { rows, errors };
}

/**
 * Load budget rows, matching each to a team by name or cost center. A team and month already on
 * file is replaced, so FP&A can re-import the same sheet after a reforecast.
 */
export async function importBudget(
  db: Db,
  companyId: string,
  text: string,
): Promise<{ saved: number; errors: string[] }> {
  const { rows, errors } = parseBudgetCsv(text);
  if (!rows.length) return { saved: 0, errors };
  const all = await db
    .select({ id: teams.id, name: teams.name, costCenter: teams.costCenter })
    .from(teams)
    .where(eq(teams.companyId, companyId));
  const byKey = new Map<string, string>();
  for (const t of all) {
    byKey.set(t.name.toLowerCase(), t.id);
    if (t.costCenter) byKey.set(t.costCenter.toLowerCase(), t.id);
  }
  let saved = 0;
  const unknown = new Set<string>();
  for (const r of rows) {
    const teamId = byKey.get(r.team.toLowerCase());
    if (!teamId) {
      unknown.add(r.team);
      continue;
    }
    await setBudgetLine(db, companyId, { teamId, ...r, source: "import" });
    saved++;
  }
  for (const t of unknown)
    errors.push(`No team called “${t}”. Add it on the Teams page, then import again.`);
  return { saved, errors };
}

export async function setBudgetLine(
  db: Db,
  companyId: string,
  l: { teamId: string; month: string; fundedFte: number; costPerFte: number; source?: string },
): Promise<string | null> {
  if (!isUuid(l.teamId) || !parseMonth(l.month)) return null;
  const month = parseMonth(l.month) ?? l.month;
  const [team] = await db
    .select({ id: teams.id })
    .from(teams)
    .where(and(eq(teams.id, l.teamId), eq(teams.companyId, companyId)));
  if (!team) return null;
  const [row] = await db
    .insert(budgetLines)
    .values({
      companyId,
      teamId: l.teamId,
      month,
      fundedFte: l.fundedFte,
      costPerFte: l.costPerFte,
      source: l.source ?? "manual",
    })
    .onConflictDoUpdate({
      target: [budgetLines.teamId, budgetLines.month],
      set: { fundedFte: l.fundedFte, costPerFte: l.costPerFte, source: l.source ?? "manual" },
    })
    .returning({ id: budgetLines.id });
  return row?.id ?? null;
}

/** Months from `start` (YYYY-MM-01), `count` long. */
export function monthsFrom(start: string, count: number): string[] {
  const [y, m] = start.split("-").map(Number);
  const out: string[] = [];
  for (let i = 0; i < count; i++) {
    const d = new Date(Date.UTC(y ?? 2000, (m ?? 1) - 1 + i, 1));
    out.push(d.toISOString().slice(0, 10));
  }
  return out;
}

export const monthStart = (d: Date): string =>
  new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1)).toISOString().slice(0, 10);

export interface BudgetCell {
  lineId: string | null;
  fundedFte: number;
  costPerFte: number | null;
  /** FTE of needs drawing on this team and month. */
  committedFte: number;
}

export interface BudgetGrid {
  months: string[];
  teams: { id: string; name: string; costCenter: string | null; cells: BudgetCell[] }[];
}

/** Funded vs. committed FTE per team and month. */
export async function budgetGrid(
  db: Db,
  companyId: string,
  start: string,
  count = 6,
): Promise<BudgetGrid> {
  const months = monthsFrom(start, count);
  const end = monthsFrom(start, count + 1)[count] ?? start;
  const [teamRows, lines, committed] = await Promise.all([
    db
      .select({ id: teams.id, name: teams.name, costCenter: teams.costCenter })
      .from(teams)
      .where(eq(teams.companyId, companyId))
      .orderBy(asc(sql`lower(${teams.name})`)),
    db
      .select()
      .from(budgetLines)
      .where(
        and(
          eq(budgetLines.companyId, companyId),
          gte(budgetLines.month, start),
          lt(budgetLines.month, end),
        ),
      ),
    db
      .select({
        teamId: staffingNeeds.teamId,
        month: sql<string>`to_char(date_trunc('month', ${staffingNeeds.neededBy}), 'YYYY-MM-DD')`,
        fte: sql<number>`sum(${staffingNeeds.fte})::float`,
      })
      .from(staffingNeeds)
      .where(
        and(
          eq(staffingNeeds.companyId, companyId),
          inArray(staffingNeeds.status, [...FUNDED_STATUSES]),
          gte(staffingNeeds.neededBy, start),
          lt(staffingNeeds.neededBy, end),
        ),
      )
      .groupBy(staffingNeeds.teamId, sql`date_trunc('month', ${staffingNeeds.neededBy})`),
  ]);
  return {
    months,
    teams: teamRows.map((t) => ({
      ...t,
      cells: months.map((m) => {
        const line = lines.find((l) => l.teamId === t.id && l.month === m);
        return {
          lineId: line?.id ?? null,
          fundedFte: line?.fundedFte ?? 0,
          costPerFte: line?.costPerFte ?? null,
          committedFte: committed.find((c) => c.teamId === t.id && c.month === m)?.fte ?? 0,
        };
      }),
    })),
  };
}

/** The latest cost per FTE on file for each team, for costing needs without a line yet. */
export async function teamCosts(db: Db, companyId: string): Promise<Map<string, number>> {
  const rows = await db
    .selectDistinctOn([budgetLines.teamId], {
      teamId: budgetLines.teamId,
      cost: budgetLines.costPerFte,
    })
    .from(budgetLines)
    .where(eq(budgetLines.companyId, companyId))
    .orderBy(budgetLines.teamId, sql`${budgetLines.month} desc`);
  return new Map(rows.map((r) => [r.teamId, r.cost]));
}

export interface QueuedNeed extends NeedRow {
  /** Annual cost at the team's loaded cost per FTE; null with no budget on file. */
  annualCost: number | null;
  /** Funded FTE left on the team's line for the needed-by month, after funded needs. */
  headroom: number | null;
}

/** Confirmed needs waiting on FP&A, with cost and how much the budget line has left. */
export async function fundingQueue(db: Db, access: PlanningAccess): Promise<QueuedNeed[]> {
  const needs = await listNeeds(db, access, { status: "confirmed" });
  if (!needs.length) return [];
  const costs = await teamCosts(db, access.companyId);
  const months = [...new Set(needs.map((n) => `${n.neededBy.slice(0, 7)}-01`))].sort();
  const first = months[0] ?? monthStart(new Date());
  const last = months[months.length - 1] ?? first;
  const span =
    (Number(last.slice(0, 4)) - Number(first.slice(0, 4))) * 12 +
    Number(last.slice(5, 7)) -
    Number(first.slice(5, 7)) +
    1;
  const grid = await budgetGrid(db, access.companyId, first, span);
  return needs.map((n) => {
    const cost = costs.get(n.teamId);
    const team = grid.teams.find((t) => t.id === n.teamId);
    const cell = team?.cells[grid.months.indexOf(`${n.neededBy.slice(0, 7)}-01`)];
    return {
      ...n,
      annualCost: cost === undefined ? null : Math.round(cost * n.fte),
      headroom:
        cell?.lineId != null ? Math.round((cell.fundedFte - cell.committedFte) * 100) / 100 : null,
    };
  });
}
