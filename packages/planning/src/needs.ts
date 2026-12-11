/**
 * Staffing needs: a requirement for work that may become one or more hires. A need starts from a
 * forecast (proposed) or a manager (confirmed), FP&A funds it, a recruiter vets it, and only then
 * does it become a Samepath role. Every step is logged, so all four groups see the same history.
 */
import {
  budgetLines,
  companyMembers,
  jobCollaborators,
  jobOutcomes,
  jobs,
  needEvents,
  pipelineEntries,
  staffingNeeds,
  teamManagers,
  teams,
  users,
  type Db,
} from "@samepath/db";
import { and, asc, desc, eq, inArray, notInArray, sql } from "drizzle-orm";
import { z } from "zod";
import { can, isUuid, seesAllTeams, seesTeam, type PlanningAccess } from "./access.js";

export const NEED_STATUSES = [
  "proposed",
  "confirmed",
  "funded",
  "vetted",
  "in_recruiting",
  "filled",
  "withdrawn",
] as const;
export type NeedStatus = (typeof NEED_STATUSES)[number];
export const NEED_STATUS_LABEL: Record<NeedStatus, string> = {
  proposed: "Proposed",
  confirmed: "Confirmed by manager",
  funded: "Funded",
  vetted: "Vetted, ready for recruiting",
  in_recruiting: "In recruiting",
  filled: "Filled",
  withdrawn: "Withdrawn",
};
/** Statuses still in play. */
export const OPEN_STATUSES = [
  "proposed",
  "confirmed",
  "funded",
  "vetted",
  "in_recruiting",
] as const;

export const CLOSE_WITH = ["hire", "contractor", "overtime", "internal_move", "upskill"] as const;
export type CloseWith = (typeof CLOSE_WITH)[number];
export const CLOSE_WITH_LABEL: Record<CloseWith, string> = {
  hire: "New hire",
  contractor: "Contractor",
  overtime: "Overtime",
  internal_move: "Internal move",
  upskill: "Upskill the team",
};

export const LEVELS = [
  "entry",
  "mid",
  "senior",
  "staff",
  "principal",
  "manager",
  "director",
  "executive",
  "unknown",
] as const;

const optionalInt = z.preprocess(
  (v) => (v === "" || v === null || v === undefined ? undefined : v),
  z.coerce.number().int().min(0).max(10_000_000).optional(),
);

export const NeedInput = z
  .object({
    teamId: z.string().regex(/^[0-9a-f-]{36}$/i, "Choose a team."),
    title: z.string().trim().min(3, "Give the need a role title.").max(120),
    roleFamily: z
      .string()
      .trim()
      .min(2, "Name the role family, like Support or Engineering.")
      .max(60),
    level: z.enum(LEVELS).default("unknown"),
    skills: z
      .union([z.string(), z.array(z.string())])
      .transform((v) =>
        [
          ...new Set(
            (Array.isArray(v) ? v : v.split(/[,;\n]/)).map((s) => s.trim()).filter(Boolean),
          ),
        ].slice(0, 12),
      )
      .default([]),
    fte: z.coerce
      .number({ error: "FTE is a number, like 1 or 0.5." })
      .gt(0, "FTE must be more than zero.")
      .max(500, "That’s more than one need should hold. Split it by team or month."),
    neededBy: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick the date the team needs them by."),
    location: z.string().trim().max(80).optional().default(""),
    remoteType: z.enum(["remote", "hybrid", "onsite", "unknown"]).default("unknown"),
    closeWith: z.enum(CLOSE_WITH).default("hire"),
    salaryMin: optionalInt,
    salaryMax: optionalInt,
    reason: z.string().trim().max(1000).optional().default(""),
  })
  .refine((n) => !n.salaryMin || !n.salaryMax || n.salaryMax >= n.salaryMin, {
    error: "The top of the pay range is below the bottom.",
    path: ["salaryMax"],
  });
export type NeedInput = z.input<typeof NeedInput>;

export interface NeedRow {
  id: string;
  teamId: string;
  teamName: string;
  costCenter: string | null;
  title: string;
  roleFamily: string;
  level: (typeof LEVELS)[number] | "intern";
  skills: string[];
  fte: number;
  neededBy: string;
  location: string | null;
  remoteType: "remote" | "hybrid" | "onsite" | "unknown";
  closeWith: CloseWith;
  salaryMin: number | null;
  salaryMax: number | null;
  reason: string | null;
  status: NeedStatus;
  forecastId: string | null;
  budgetLineId: string | null;
  createdAt: Date;
  confirmedAt: Date | null;
  fundedAt: Date | null;
  vettedAt: Date | null;
  recruitingAt: Date | null;
  filledAt: Date | null;
  withdrawnAt: Date | null;
}

const needColumns = {
  id: staffingNeeds.id,
  teamId: staffingNeeds.teamId,
  teamName: teams.name,
  costCenter: teams.costCenter,
  title: staffingNeeds.title,
  roleFamily: staffingNeeds.roleFamily,
  level: staffingNeeds.level,
  skills: staffingNeeds.skills,
  fte: staffingNeeds.fte,
  neededBy: staffingNeeds.neededBy,
  location: staffingNeeds.location,
  remoteType: staffingNeeds.remoteType,
  closeWith: staffingNeeds.closeWith,
  salaryMin: staffingNeeds.salaryMin,
  salaryMax: staffingNeeds.salaryMax,
  reason: staffingNeeds.reason,
  status: staffingNeeds.status,
  forecastId: staffingNeeds.forecastId,
  budgetLineId: staffingNeeds.budgetLineId,
  createdAt: staffingNeeds.createdAt,
  confirmedAt: staffingNeeds.confirmedAt,
  fundedAt: staffingNeeds.fundedAt,
  vettedAt: staffingNeeds.vettedAt,
  recruitingAt: staffingNeeds.recruitingAt,
  filledAt: staffingNeeds.filledAt,
  withdrawnAt: staffingNeeds.withdrawnAt,
};

const toRow = (r: Omit<NeedRow, "closeWith"> & { closeWith: string }): NeedRow => ({
  ...r,
  closeWith: (CLOSE_WITH as readonly string[]).includes(r.closeWith)
    ? (r.closeWith as CloseWith)
    : "hire",
});

export type NeedResult = { ok: true; id: string } | { ok: false; field: string; message: string };

const issueOf = (err: z.ZodError) => {
  const issue = err.issues[0];
  return {
    ok: false as const,
    field: String(issue?.path[0] ?? "title"),
    message: issue?.message ?? "Check the need",
  };
};

async function log(
  db: Db,
  e: {
    needId: string;
    companyId: string;
    actorId: string | null;
    action: string;
    from?: NeedStatus | null;
    to?: NeedStatus | null;
    changes?: Record<string, { from: unknown; to: unknown }> | null;
    note?: string | null;
  },
  now: Date,
) {
  await db.insert(needEvents).values({
    needId: e.needId,
    companyId: e.companyId,
    actorId: e.actorId,
    action: e.action,
    fromStatus: e.from ?? null,
    toStatus: e.to ?? null,
    changes: e.changes ?? null,
    note: e.note?.trim() ? e.note.trim().slice(0, 1000) : null,
    createdAt: now,
  });
}

const teamOf = async (db: Db, companyId: string, teamId: string) => {
  const [t] = await db
    .select({ id: teams.id })
    .from(teams)
    .where(and(eq(teams.id, teamId), eq(teams.companyId, companyId)));
  return t ?? null;
};

/**
 * Create a need. A manager stating their own team's need confirms it as they go; anything else
 * (a recruiter on their behalf, a forecast) starts as proposed for the manager to confirm.
 */
export async function createNeed(
  db: Db,
  access: PlanningAccess,
  input: NeedInput,
  opts: { forecastId?: string | null; now?: Date } = {},
): Promise<NeedResult> {
  const now = opts.now ?? new Date();
  const parsed = NeedInput.safeParse(input);
  if (!parsed.success) return issueOf(parsed.error);
  const p = parsed.data;
  if (!(await teamOf(db, access.companyId, p.teamId)))
    return { ok: false, field: "teamId", message: "Choose one of your teams." };
  const fromForecast = !!opts.forecastId;
  if (fromForecast ? !can.forecast(access) : !can.createNeed(access, p.teamId))
    return { ok: false, field: "teamId", message: "You can only add needs for teams you manage." };
  const status: NeedStatus =
    !fromForecast && can.confirm(access, p.teamId) ? "confirmed" : "proposed";
  const [row] = await db
    .insert(staffingNeeds)
    .values({
      companyId: access.companyId,
      teamId: p.teamId,
      title: p.title,
      roleFamily: p.roleFamily,
      level: p.level,
      skills: p.skills,
      fte: p.fte,
      neededBy: p.neededBy,
      location: p.location || null,
      remoteType: p.remoteType,
      closeWith: p.closeWith,
      salaryMin: p.salaryMin ?? null,
      salaryMax: p.salaryMax ?? null,
      reason: p.reason || null,
      forecastId: opts.forecastId ?? null,
      status,
      createdBy: access.userId,
      createdAt: now,
      updatedAt: now,
      confirmedAt: status === "confirmed" ? now : null,
    })
    .returning({ id: staffingNeeds.id });
  if (!row) throw new Error("need insert returned nothing");
  await log(
    db,
    {
      needId: row.id,
      companyId: access.companyId,
      actorId: access.userId,
      action: fromForecast ? "proposed_from_forecast" : "created",
      to: status,
    },
    now,
  );
  return { ok: true, id: row.id };
}

export interface NeedFilters {
  status?: NeedStatus | "open" | "";
  teamId?: string;
}

/** Needs this person can see, newest needed-by date last. */
export async function listNeeds(
  db: Db,
  access: PlanningAccess,
  filters: NeedFilters = {},
): Promise<NeedRow[]> {
  const where = [eq(staffingNeeds.companyId, access.companyId)];
  if (!seesAllTeams(access)) {
    if (!access.managed.size) return [];
    where.push(inArray(staffingNeeds.teamId, [...access.managed]));
  }
  if (filters.teamId && isUuid(filters.teamId))
    where.push(eq(staffingNeeds.teamId, filters.teamId));
  if (filters.status === "open") where.push(inArray(staffingNeeds.status, [...OPEN_STATUSES]));
  else if (filters.status) where.push(eq(staffingNeeds.status, filters.status));
  const rows = await db
    .select(needColumns)
    .from(staffingNeeds)
    .innerJoin(teams, eq(teams.id, staffingNeeds.teamId))
    .where(and(...where))
    .orderBy(asc(staffingNeeds.neededBy), asc(staffingNeeds.createdAt));
  return rows.map(toRow);
}

/** What this person should do next on a need, if anything. */
export function nextStep(
  access: PlanningAccess,
  need: Pick<NeedRow, "status" | "teamId">,
): "confirm" | "fund" | "vet" | "publish" | null {
  switch (need.status) {
    case "proposed":
      return can.confirm(access, need.teamId) ? "confirm" : null;
    case "confirmed":
      return can.fund(access) ? "fund" : null;
    case "funded":
      return can.vet(access) ? "vet" : null;
    case "vetted":
      return can.publish(access) ? "publish" : null;
    default:
      return null;
  }
}

export const NEXT_STEP_LABEL = {
  confirm: "Confirm or adjust",
  fund: "Fund or defer",
  vet: "Vet for recruiting",
  publish: "Publish as a role",
} as const;

/** The needs waiting on this person. */
export const waitingOn = (access: PlanningAccess, needs: NeedRow[]): NeedRow[] =>
  needs.filter((n) => nextStep(access, n) !== null);

export interface NeedEvent {
  id: string;
  action: string;
  actorName: string | null;
  from: NeedStatus | null;
  to: NeedStatus | null;
  changes: Record<string, { from: unknown; to: unknown }> | null;
  note: string | null;
  at: Date;
}

export interface NeedDetail extends NeedRow {
  events: NeedEvent[];
  roles: { id: string; title: string; closed: boolean }[];
  budget: { id: string; month: string; fundedFte: number; costPerFte: number } | null;
  hires: number;
}

export async function getNeed(
  db: Db,
  access: PlanningAccess,
  needId: string,
): Promise<NeedDetail | null> {
  if (!isUuid(needId)) return null;
  const [row] = await db
    .select(needColumns)
    .from(staffingNeeds)
    .innerJoin(teams, eq(teams.id, staffingNeeds.teamId))
    .where(and(eq(staffingNeeds.id, needId), eq(staffingNeeds.companyId, access.companyId)));
  if (!row || !seesTeam(access, row.teamId)) return null;
  const [events, roles, budget, hires] = await Promise.all([
    db
      .select({
        id: needEvents.id,
        action: needEvents.action,
        actorName: users.name,
        actorEmail: users.email,
        from: needEvents.fromStatus,
        to: needEvents.toStatus,
        changes: needEvents.changes,
        note: needEvents.note,
        at: needEvents.createdAt,
      })
      .from(needEvents)
      .leftJoin(users, eq(users.id, needEvents.actorId))
      .where(eq(needEvents.needId, needId))
      .orderBy(desc(needEvents.createdAt), desc(needEvents.id)),
    db
      .select({ id: jobs.id, title: jobs.title, closedAt: jobs.closedAt, hiddenAt: jobs.hiddenAt })
      .from(jobs)
      .where(eq(jobs.needId, needId)),
    row.budgetLineId
      ? db
          .select({
            id: budgetLines.id,
            month: budgetLines.month,
            fundedFte: budgetLines.fundedFte,
            costPerFte: budgetLines.costPerFte,
          })
          .from(budgetLines)
          .where(eq(budgetLines.id, row.budgetLineId))
      : Promise.resolve([]),
    hiresFor(db, needId),
  ]);
  return {
    ...toRow(row),
    events: events.map((e) => ({
      id: e.id,
      action: e.action,
      actorName: e.actorName?.trim() || e.actorEmail?.split("@")[0] || null,
      from: e.from,
      to: e.to,
      changes: e.changes,
      note: e.note,
      at: e.at,
    })),
    roles: roles.map((r) => ({ id: r.id, title: r.title, closed: !!(r.closedAt ?? r.hiddenAt) })),
    budget: budget[0] ?? null,
    hires,
  };
}

const EDITABLE = [
  "title",
  "roleFamily",
  "level",
  "skills",
  "fte",
  "neededBy",
  "location",
  "remoteType",
  "closeWith",
  "salaryMin",
  "salaryMax",
  "reason",
] as const;

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** Adjust a need. Every changed field is logged, including changes after recruiting starts. */
export async function updateNeed(
  db: Db,
  access: PlanningAccess,
  needId: string,
  input: NeedInput,
  note = "",
  now = new Date(),
): Promise<NeedResult> {
  const need = await getNeed(db, access, needId);
  if (!need) return { ok: false, field: "title", message: "That need wasn’t found." };
  if (!can.edit(access, need.teamId) || need.status === "filled" || need.status === "withdrawn")
    return { ok: false, field: "title", message: "You can’t change this need." };
  const parsed = NeedInput.safeParse({ ...input, teamId: need.teamId });
  if (!parsed.success) return issueOf(parsed.error);
  const p = parsed.data;
  const next = {
    title: p.title,
    roleFamily: p.roleFamily,
    level: p.level,
    skills: p.skills,
    fte: p.fte,
    neededBy: p.neededBy,
    location: p.location || null,
    remoteType: p.remoteType,
    closeWith: p.closeWith,
    salaryMin: p.salaryMin ?? null,
    salaryMax: p.salaryMax ?? null,
    reason: p.reason || null,
  };
  const changes: Record<string, { from: unknown; to: unknown }> = {};
  for (const k of EDITABLE)
    if (!same(need[k], next[k])) changes[k] = { from: need[k], to: next[k] };
  if (!Object.keys(changes).length && !note.trim()) return { ok: true, id: need.id };
  await db
    .update(staffingNeeds)
    .set({ ...next, updatedAt: now })
    .where(eq(staffingNeeds.id, need.id));
  await log(
    db,
    {
      needId: need.id,
      companyId: access.companyId,
      actorId: access.userId,
      action: "edited",
      changes: Object.keys(changes).length ? changes : null,
      note,
    },
    now,
  );
  return { ok: true, id: need.id };
}

export type StepAction = "confirm" | "fund" | "defer" | "vet" | "withdraw" | "fill" | "reopen";
export type StepResult = { ok: true; status: NeedStatus } | { ok: false; message: string };

/**
 * Move a need along: confirm (manager), fund or defer (FP&A), vet (recruiter), withdraw (manager,
 * FP&A or owner, with a reason), fill (recruiter, by hand), reopen a withdrawn need.
 */
export async function stepNeed(
  db: Db,
  access: PlanningAccess,
  needId: string,
  action: StepAction,
  opts: { note?: string; budgetLineId?: string | null; now?: Date } = {},
): Promise<StepResult> {
  const now = opts.now ?? new Date();
  const need = await getNeed(db, access, needId);
  if (!need) return { ok: false, message: "That need wasn’t found." };
  const note = opts.note?.trim() ?? "";
  const from = need.status;
  const no = (message: string): StepResult => ({ ok: false, message });
  let to: NeedStatus = from;
  const set: Partial<typeof staffingNeeds.$inferInsert> = { updatedAt: now };
  switch (action) {
    case "confirm":
      if (from !== "proposed") return no("Only a proposed need can be confirmed.");
      if (!can.confirm(access, need.teamId)) return no("Only the team’s manager can confirm it.");
      to = "confirmed";
      set.confirmedAt = now;
      break;
    case "fund": {
      if (from !== "confirmed") return no("Only a confirmed need can be funded.");
      if (!can.fund(access)) return no("Only finance can fund a need.");
      const line = await budgetLineFor(db, access.companyId, need, opts.budgetLineId);
      to = "funded";
      set.fundedAt = now;
      set.budgetLineId = line?.id ?? null;
      break;
    }
    case "defer":
      if (from !== "confirmed") return no("Only a confirmed need can be deferred.");
      if (!can.fund(access)) return no("Only finance can defer a need.");
      if (!note) return no("Say why it’s deferred and until when.");
      break;
    case "vet":
      if (from !== "funded") return no("Only a funded need can be vetted.");
      if (!can.vet(access)) return no("Only a recruiter can vet a need.");
      to = "vetted";
      set.vettedAt = now;
      break;
    case "withdraw":
      if (from === "filled" || from === "withdrawn") return no("This need is already closed.");
      if (!(can.confirm(access, need.teamId) || can.fund(access)))
        return no("Only the team’s manager or finance can withdraw it.");
      if (!note) return no("Say why it’s withdrawn, so everyone sees the reason.");
      to = "withdrawn";
      set.withdrawnAt = now;
      break;
    case "fill":
      if (from !== "in_recruiting") return no("Only a need in recruiting can be filled.");
      if (!can.vet(access)) return no("Only a recruiter can mark a need filled.");
      to = "filled";
      set.filledAt = now;
      break;
    case "reopen":
      if (from !== "withdrawn") return no("Only a withdrawn need can be reopened.");
      if (!can.confirm(access, need.teamId)) return no("Only the team’s manager can reopen it.");
      to = "proposed";
      set.withdrawnAt = null;
      set.confirmedAt = null;
      set.fundedAt = null;
      set.vettedAt = null;
      set.budgetLineId = null;
      break;
  }
  set.status = to;
  await db.update(staffingNeeds).set(set).where(eq(staffingNeeds.id, need.id));
  await log(
    db,
    {
      needId: need.id,
      companyId: access.companyId,
      actorId: access.userId,
      action,
      from,
      to: to === from ? null : to,
      note,
    },
    now,
  );
  return { ok: true, status: to };
}

/** The budget line a need draws on: the one named, else its team's line for the needed-by month. */
async function budgetLineFor(
  db: Db,
  companyId: string,
  need: Pick<NeedRow, "teamId" | "neededBy">,
  named?: string | null,
) {
  if (named && isUuid(named)) {
    const [line] = await db
      .select({ id: budgetLines.id })
      .from(budgetLines)
      .where(
        and(
          eq(budgetLines.id, named),
          eq(budgetLines.companyId, companyId),
          eq(budgetLines.teamId, need.teamId),
        ),
      );
    if (line) return line;
  }
  const month = `${need.neededBy.slice(0, 7)}-01`;
  const [line] = await db
    .select({ id: budgetLines.id })
    .from(budgetLines)
    .where(and(eq(budgetLines.teamId, need.teamId), eq(budgetLines.month, month)));
  return line ?? null;
}

/**
 * A role now carries the need. The need moves into recruiting, and its team's managers are added to
 * the role so they review candidates, as hiring managers do today.
 */
export async function linkRole(
  db: Db,
  access: PlanningAccess,
  needId: string,
  jobId: string,
  now = new Date(),
): Promise<StepResult> {
  const need = await getNeed(db, access, needId);
  if (!need) return { ok: false, message: "That need wasn’t found." };
  if (!can.publish(access)) return { ok: false, message: "Only a recruiter can open a role." };
  if (need.status !== "vetted" && need.status !== "in_recruiting")
    return { ok: false, message: "Vet the need before opening a role for it." };
  if (!isUuid(jobId)) return { ok: false, message: "Choose one of your roles." };
  const updated = await db
    .update(jobs)
    .set({ needId: need.id })
    .where(and(eq(jobs.id, jobId), eq(jobs.companyId, access.companyId)))
    .returning({ id: jobs.id, title: jobs.title });
  const role = updated[0];
  if (!role) return { ok: false, message: "Choose one of your roles." };
  const managers = await db
    .select({ userId: teamManagers.userId })
    .from(teamManagers)
    .innerJoin(
      companyMembers,
      and(
        eq(companyMembers.userId, teamManagers.userId),
        eq(companyMembers.companyId, teamManagers.companyId),
      ),
    )
    .where(eq(teamManagers.teamId, need.teamId));
  if (managers.length)
    await db
      .insert(jobCollaborators)
      .values(
        managers.map((m) => ({
          jobId: role.id,
          userId: m.userId,
          companyId: access.companyId,
          addedBy: access.userId,
        })),
      )
      .onConflictDoNothing();
  const from = need.status;
  if (from === "vetted")
    await db
      .update(staffingNeeds)
      .set({ status: "in_recruiting", recruitingAt: now, updatedAt: now })
      .where(eq(staffingNeeds.id, need.id));
  await log(
    db,
    {
      needId: need.id,
      companyId: access.companyId,
      actorId: access.userId,
      action: "role_opened",
      from,
      to: from === "vetted" ? "in_recruiting" : null,
      note: role.title,
    },
    now,
  );
  return { ok: true, status: "in_recruiting" };
}

/** People hired against a need: pipeline hires on its roles, plus roles filled elsewhere. */
export async function hiresFor(db: Db, needId: string): Promise<number> {
  const roles = db.select({ id: jobs.id }).from(jobs).where(eq(jobs.needId, needId));
  const [[hired], [elsewhere]] = await Promise.all([
    db
      .select({ n: sql<number>`count(*)::int` })
      .from(pipelineEntries)
      .where(and(inArray(pipelineEntries.jobId, roles), eq(pipelineEntries.stage, "hired"))),
    db
      .select({ n: sql<number>`count(*)::int` })
      .from(jobOutcomes)
      .where(and(inArray(jobOutcomes.jobId, roles), eq(jobOutcomes.outcome, "elsewhere"))),
  ]);
  return (hired?.n ?? 0) + (elsewhere?.n ?? 0);
}

/**
 * After a hire or an outcome on a role: once the need's roles have hired as many people as its FTE
 * (rounded up), the need is filled. Returns the need's id when it just filled.
 */
export async function syncNeedFromRole(
  db: Db,
  jobId: string,
  actorId: string | null,
  now = new Date(),
): Promise<string | null> {
  if (!isUuid(jobId)) return null;
  const [row] = await db
    .select({
      needId: staffingNeeds.id,
      companyId: staffingNeeds.companyId,
      fte: staffingNeeds.fte,
      status: staffingNeeds.status,
    })
    .from(jobs)
    .innerJoin(staffingNeeds, eq(staffingNeeds.id, jobs.needId))
    .where(eq(jobs.id, jobId));
  if (!row || row.status !== "in_recruiting") return null;
  const hires = await hiresFor(db, row.needId);
  if (hires < Math.ceil(row.fte - 0.001)) return null;
  await db
    .update(staffingNeeds)
    .set({ status: "filled", filledAt: now, updatedAt: now })
    .where(eq(staffingNeeds.id, row.needId));
  await log(
    db,
    {
      needId: row.needId,
      companyId: row.companyId,
      actorId,
      action: "filled_from_pipeline",
      from: "in_recruiting",
      to: "filled",
      note: `${String(hires)} hired`,
    },
    now,
  );
  return row.needId;
}

/** The roles a need can be linked to: the company's open roles without a need yet. */
export async function linkableRoles(db: Db, companyId: string) {
  return db
    .select({ id: jobs.id, title: jobs.title, location: jobs.location })
    .from(jobs)
    .where(
      and(
        eq(jobs.companyId, companyId),
        sql`${jobs.needId} is null`,
        sql`${jobs.closedAt} is null`,
        sql`${jobs.hiddenAt} is null`,
      ),
    )
    .orderBy(asc(jobs.title))
    .limit(200);
}

/** The need a role was opened for, for a link back from the role page. */
export async function needForRole(db: Db, companyId: string, jobId: string) {
  if (!isUuid(jobId)) return null;
  const [row] = await db
    .select({ id: staffingNeeds.id, title: staffingNeeds.title, status: staffingNeeds.status })
    .from(jobs)
    .innerJoin(staffingNeeds, eq(staffingNeeds.id, jobs.needId))
    .where(and(eq(jobs.id, jobId), eq(jobs.companyId, companyId)));
  return row ?? null;
}

/** Who to tell when a need reaches a step: the people who act on that step. */
export async function whoActsNext(
  db: Db,
  companyId: string,
  need: Pick<NeedRow, "status" | "teamId">,
): Promise<string[]> {
  if (need.status === "proposed") {
    const rows = await db
      .select({ userId: teamManagers.userId })
      .from(teamManagers)
      .where(eq(teamManagers.teamId, need.teamId));
    return rows.map((r) => r.userId);
  }
  const roles =
    need.status === "confirmed"
      ? (["finance"] as const)
      : need.status === "funded" || need.status === "vetted"
        ? (["recruiter"] as const)
        : null;
  if (!roles) return [];
  const rows = await db
    .select({ userId: companyMembers.userId })
    .from(companyMembers)
    .where(and(eq(companyMembers.companyId, companyId), inArray(companyMembers.role, [...roles])));
  return rows.map((r) => r.userId);
}

/** Open needs for a team, in FTE, which forecasts treat as already on the way. */
export async function openNeedFte(db: Db, teamId: string): Promise<number> {
  const [row] = await db
    .select({ fte: sql<number>`coalesce(sum(${staffingNeeds.fte}), 0)::float` })
    .from(staffingNeeds)
    .where(
      and(
        eq(staffingNeeds.teamId, teamId),
        notInArray(staffingNeeds.status, ["filled", "withdrawn"]),
      ),
    );
  return row?.fte ?? 0;
}
