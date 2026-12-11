/**
 * WFM forecasts for any kind of work. A forecast names what is counted (calls, claims, site visits,
 * story points), the effort per unit and shrinkage, and a volume per month. Samepath turns that
 * into required FTE, compares it with the team's headcount and open needs, and proposes needs for
 * the gap.
 */
import { requiredFte, roundFte, staffingGap, WORK_TYPES, type WorkType } from "@samepath/core";
import { teams, workForecasts, type Db } from "@samepath/db";
import { and, asc, eq } from "drizzle-orm";
import { z } from "zod";
import { can, isUuid, type PlanningAccess } from "./access.js";
import { parseMonth } from "./budget.js";
import { createNeed, openNeedFte, type NeedResult } from "./needs.js";

export interface Period {
  month: string;
  volume: number;
  actualFte?: number | null;
}

const numberLike = (msg: string) => z.coerce.number({ error: msg });

export const ForecastInput = z.object({
  teamId: z.string().regex(/^[0-9a-f-]{36}$/i, "Choose a team."),
  name: z.string().trim().min(2, "Name the forecast.").max(80),
  workType: z.enum(WORK_TYPES as [WorkType, ...WorkType[]]),
  driver: z.string().trim().min(2, "Say what is counted, like claims or calls.").max(40),
  roleFamily: z.string().trim().min(2, "Name the role family that does this work.").max(60),
  hoursPerUnit: numberLike("Hours per unit is a number.")
    .gt(0, "Hours per unit must be more than zero.")
    .max(10_000),
  shrinkage: numberLike("Shrinkage is a percentage.")
    .min(0, "Shrinkage can’t be negative.")
    .max(90, "Shrinkage above 90% leaves no time for the work."),
  paidHours: numberLike("Paid hours is a number.").int().min(1).max(744).default(160),
  /** Lines of "2027-01, 1200" or "2027-01, 1200, 9" (with actual FTE). */
  periods: z.string().max(5000).default(""),
});
export type ForecastInput = z.input<typeof ForecastInput>;

/** Reads "month, volume[, actual FTE]" lines. */
export function parsePeriods(text: string): { periods: Period[]; errors: string[] } {
  const periods: Period[] = [];
  const errors: string[] = [];
  text
    .split(/\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .slice(0, 36)
    .forEach((line, i) => {
      const [m, v, a] = line.split(/[,\t;]/).map((s) => s.trim());
      const month = parseMonth(m ?? "");
      const volume = Number((v ?? "").replace(/,/g, ""));
      const actual = a ? Number(a) : null;
      if (!month || !Number.isFinite(volume) || volume < 0)
        errors.push(`Line ${String(i + 1)}: write it as 2027-01, 1200.`);
      else if (actual !== null && !Number.isFinite(actual))
        errors.push(`Line ${String(i + 1)}: actual FTE should be a number.`);
      else periods.push({ month, volume, actualFte: actual });
    });
  const seen = new Set<string>();
  const unique = periods.filter((p) => !seen.has(p.month) && seen.add(p.month));
  return { periods: unique.sort((a, b) => a.month.localeCompare(b.month)), errors };
}

export const periodsText = (periods: Period[]): string =>
  periods
    .map(
      (p) =>
        `${p.month.slice(0, 7)}, ${String(p.volume)}${p.actualFte != null ? `, ${String(p.actualFte)}` : ""}`,
    )
    .join("\n");

export type ForecastResult =
  { ok: true; id: string } | { ok: false; field: string; message: string };

export async function saveForecast(
  db: Db,
  access: PlanningAccess,
  input: ForecastInput,
  forecastId?: string,
  now = new Date(),
): Promise<ForecastResult> {
  if (!can.forecast(access))
    return { ok: false, field: "name", message: "Only planners can change forecasts." };
  const parsed = ForecastInput.safeParse(input);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return {
      ok: false,
      field: String(issue?.path[0] ?? "name"),
      message: issue?.message ?? "Check the forecast",
    };
  }
  const p = parsed.data;
  const { periods, errors } = parsePeriods(p.periods);
  if (errors.length) return { ok: false, field: "periods", message: errors[0] ?? "" };
  if (!periods.length)
    return { ok: false, field: "periods", message: "Add at least one month of volume." };
  const [team] = await db
    .select({ id: teams.id })
    .from(teams)
    .where(and(eq(teams.id, p.teamId), eq(teams.companyId, access.companyId)));
  if (!team) return { ok: false, field: "teamId", message: "Choose one of your teams." };
  const values = {
    teamId: p.teamId,
    name: p.name,
    workType: p.workType,
    driver: p.driver,
    roleFamily: p.roleFamily,
    hoursPerUnit: p.hoursPerUnit,
    shrinkage: p.shrinkage / 100,
    paidHours: p.paidHours,
    periods,
    updatedAt: now,
  };
  if (forecastId) {
    const rows = await db
      .update(workForecasts)
      .set(values)
      .where(and(eq(workForecasts.id, forecastId), eq(workForecasts.companyId, access.companyId)))
      .returning({ id: workForecasts.id });
    const row = rows[0];
    return row
      ? { ok: true, id: row.id }
      : { ok: false, field: "name", message: "That forecast wasn’t found." };
  }
  const [row] = await db
    .insert(workForecasts)
    .values({ companyId: access.companyId, createdBy: access.userId, createdAt: now, ...values })
    .returning({ id: workForecasts.id });
  if (!row) throw new Error("forecast insert returned nothing");
  return { ok: true, id: row.id };
}

export interface ForecastMonth extends Period {
  requiredFte: number;
  /** Required less headcount and open needs. Positive means short. */
  gap: number;
  toHire: number;
}

export interface Forecast {
  id: string;
  teamId: string;
  teamName: string;
  name: string;
  workType: WorkType;
  driver: string;
  roleFamily: string;
  hoursPerUnit: number;
  /** Percent, 0 to 90. */
  shrinkage: number;
  paidHours: number;
  headcount: number;
  openNeedFte: number;
  months: ForecastMonth[];
  peakGap: number;
  /** Mean absolute percentage error against actual FTE, where months have actuals. */
  accuracy: number | null;
}

type ForecastRow = typeof workForecasts.$inferSelect & {
  teamName: string;
  headcount: number;
};

/** Required FTE by month, scaled by a volume change (a scenario: 0.1 for +10%). */
function shape(r: ForecastRow, open: number, volumeChange = 0): Forecast {
  const have = r.headcount + open;
  const months = r.periods.map((p) => {
    const req = requiredFte({
      volume: p.volume * (1 + volumeChange),
      hoursPerUnit: r.hoursPerUnit,
      shrinkage: r.shrinkage,
      paidHours: r.paidHours,
    });
    return { ...p, requiredFte: req, ...staffingGap(req, have) };
  });
  const withActual = months.filter((m) => m.actualFte != null && m.actualFte > 0);
  const accuracy = withActual.length
    ? Math.round(
        (withActual.reduce(
          (s, m) => s + Math.abs(m.requiredFte - (m.actualFte ?? 0)) / (m.actualFte ?? 1),
          0,
        ) /
          withActual.length) *
          1000,
      ) / 10
    : null;
  return {
    id: r.id,
    teamId: r.teamId,
    teamName: r.teamName,
    name: r.name,
    workType: r.workType,
    driver: r.driver,
    roleFamily: r.roleFamily,
    hoursPerUnit: r.hoursPerUnit,
    shrinkage: Math.round(r.shrinkage * 1000) / 10,
    paidHours: r.paidHours,
    headcount: r.headcount,
    openNeedFte: open,
    months,
    peakGap: months.reduce((m, x) => Math.max(m, x.gap), 0),
    accuracy,
  };
}

const select = (db: Db) =>
  db
    .select({
      id: workForecasts.id,
      companyId: workForecasts.companyId,
      teamId: workForecasts.teamId,
      name: workForecasts.name,
      workType: workForecasts.workType,
      driver: workForecasts.driver,
      roleFamily: workForecasts.roleFamily,
      hoursPerUnit: workForecasts.hoursPerUnit,
      shrinkage: workForecasts.shrinkage,
      paidHours: workForecasts.paidHours,
      periods: workForecasts.periods,
      createdBy: workForecasts.createdBy,
      createdAt: workForecasts.createdAt,
      updatedAt: workForecasts.updatedAt,
      teamName: teams.name,
      headcount: teams.headcount,
    })
    .from(workForecasts)
    .innerJoin(teams, eq(teams.id, workForecasts.teamId));

export async function listForecasts(
  db: Db,
  companyId: string,
  volumeChange = 0,
): Promise<Forecast[]> {
  if (!isUuid(companyId)) return [];
  const rows = await select(db)
    .where(eq(workForecasts.companyId, companyId))
    .orderBy(asc(teams.name), asc(workForecasts.name));
  const open = new Map<string, number>();
  for (const t of new Set(rows.map((r) => r.teamId))) open.set(t, await openNeedFte(db, t));
  return rows.map((r) => shape(r, open.get(r.teamId) ?? 0, volumeChange));
}

export async function getForecast(
  db: Db,
  companyId: string,
  forecastId: string,
): Promise<Forecast | null> {
  if (!isUuid(forecastId)) return null;
  const [row] = await select(db).where(
    and(eq(workForecasts.id, forecastId), eq(workForecasts.companyId, companyId)),
  );
  if (!row) return null;
  return shape(row, await openNeedFte(db, row.teamId));
}

export async function deleteForecast(
  db: Db,
  access: PlanningAccess,
  forecastId: string,
): Promise<boolean> {
  if (!can.forecast(access) || !isUuid(forecastId)) return false;
  const rows = await db
    .delete(workForecasts)
    .where(and(eq(workForecasts.id, forecastId), eq(workForecasts.companyId, access.companyId)))
    .returning({ id: workForecasts.id });
  return rows.length > 0;
}

/**
 * Propose one need for the forecast's gap: sized to the largest shortfall across its months and
 * needed by the first short month, for the team's manager to confirm.
 */
export async function proposeNeedFromForecast(
  db: Db,
  access: PlanningAccess,
  forecastId: string,
  now = new Date(),
): Promise<NeedResult> {
  const f = await getForecast(db, access.companyId, forecastId);
  if (!f) return { ok: false, field: "forecast", message: "That forecast wasn’t found." };
  const short = f.months.filter((m) => m.toHire > 0);
  const first = short[0];
  if (!first)
    return {
      ok: false,
      field: "forecast",
      message: "The team’s headcount and open needs already cover this forecast.",
    };
  const fte = short.reduce((n, m) => Math.max(n, m.toHire), 0);
  return createNeed(
    db,
    access,
    {
      teamId: f.teamId,
      title: f.roleFamily,
      roleFamily: f.roleFamily,
      fte,
      neededBy: first.month,
      reason:
        `From the “${f.name}” forecast: ${String(roundFte(first.requiredFte))} FTE needed in ` +
        `${first.month.slice(0, 7)} for ${String(first.volume)} ${f.driver}, against ` +
        `${String(f.headcount)} on the team and ${String(f.openNeedFte)} already open.`,
    },
    { forecastId: f.id, now },
  );
}
