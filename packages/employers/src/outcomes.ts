/**
 * How roles end, and what a company's hiring on samepath adds up to: a private report for the
 * team, and a few honest public facts for the company page.
 */
import {
  companies,
  inviteMessages,
  jobInvites,
  jobOutcomes,
  jobs,
  pipelineEntries,
  sources,
  type Db,
} from "@samepath/db";
import { and, eq, gte, inArray, isNull, sql } from "drizzle-orm";
import { ownJob } from "./insights.js";
import { inviteStats, type InviteStats } from "./outreach.js";

const UUID = /^[0-9a-f-]{36}$/i;
const DAY = 86_400_000;

export const OUTCOMES = ["samepath", "elsewhere", "not_filled"] as const;
export type Outcome = (typeof OUTCOMES)[number];
export const OUTCOME_LABEL: Record<Outcome, string> = {
  samepath: "Filled through samepath",
  elsewhere: "Filled another way",
  not_filled: "Not filled",
};

export interface RoleOutcome {
  outcome: Outcome;
  hiredUserId: string | null;
  recordedAt: Date;
  /** Days from posting to the outcome. */
  daysToFill: number | null;
}

export async function getOutcome(
  db: Db,
  companyId: string,
  jobId: string,
): Promise<RoleOutcome | null> {
  if (!UUID.test(jobId) || !UUID.test(companyId)) return null;
  const [row] = await db
    .select({
      outcome: jobOutcomes.outcome,
      hiredUserId: jobOutcomes.hiredUserId,
      recordedAt: jobOutcomes.recordedAt,
      postedAt: jobs.postedAt,
      firstSeenAt: jobs.firstSeenAt,
    })
    .from(jobOutcomes)
    .innerJoin(jobs, eq(jobs.id, jobOutcomes.jobId))
    .where(and(eq(jobOutcomes.jobId, jobId), eq(jobOutcomes.companyId, companyId)));
  if (!row) return null;
  const start = row.postedAt ?? row.firstSeenAt;
  return {
    outcome: row.outcome as Outcome,
    hiredUserId: row.hiredUserId,
    recordedAt: row.recordedAt,
    daysToFill:
      row.outcome === "not_filled"
        ? null
        : Math.max(0, Math.round((row.recordedAt.getTime() - start.getTime()) / DAY)),
  };
}

export type OutcomeResult = { ok: true; closed: boolean } | { ok: false; message: string };

/**
 * Record how a role ended. A samepath hire must be someone in this role's pipeline; they move to
 * Hired. A direct post closes on samepath; imported roles close when the hiring system says so.
 */
export async function recordOutcome(
  db: Db,
  input: {
    companyId: string;
    jobId: string;
    outcome: string;
    hiredUserId?: string;
    recordedBy: string;
  },
  now = new Date(),
): Promise<OutcomeResult> {
  const job = await ownJob(db, input.companyId, input.jobId);
  if (!job) return { ok: false, message: "That role wasn’t found." };
  if (!(OUTCOMES as readonly string[]).includes(input.outcome))
    return { ok: false, message: "Choose how the role ended." };
  const outcome = input.outcome as Outcome;
  let hired: string | null = null;
  if (outcome === "samepath") {
    if (!input.hiredUserId || !UUID.test(input.hiredUserId))
      return { ok: false, message: "Choose who you hired." };
    const [entry] = await db
      .select({ id: pipelineEntries.id })
      .from(pipelineEntries)
      .where(
        and(eq(pipelineEntries.jobId, input.jobId), eq(pipelineEntries.userId, input.hiredUserId)),
      );
    if (!entry) return { ok: false, message: "Only people in this role’s pipeline can be chosen." };
    hired = input.hiredUserId;
    await db
      .update(pipelineEntries)
      .set({ stage: "hired", stageChangedAt: now })
      .where(eq(pipelineEntries.id, entry.id));
  }
  await db
    .insert(jobOutcomes)
    .values({
      jobId: input.jobId,
      companyId: input.companyId,
      outcome,
      hiredUserId: hired,
      recordedBy: input.recordedBy,
      recordedAt: now,
    })
    .onConflictDoUpdate({
      target: jobOutcomes.jobId,
      set: { outcome, hiredUserId: hired, recordedBy: input.recordedBy, recordedAt: now },
    });
  const [source] = await db
    .select({ kind: sources.kind })
    .from(sources)
    .where(eq(sources.id, job.sourceId));
  let closed = false;
  if (source?.kind === "direct" && !job.closedAt) {
    await db.update(jobs).set({ closedAt: now }).where(eq(jobs.id, input.jobId));
    closed = true;
  }
  return { ok: true, closed };
}

/** Undo a recorded outcome (a mistake, or the hire fell through). Doesn't reopen a closed post. */
export async function clearOutcome(db: Db, companyId: string, jobId: string): Promise<boolean> {
  if (!UUID.test(jobId)) return false;
  const rows = await db
    .delete(jobOutcomes)
    .where(and(eq(jobOutcomes.jobId, jobId), eq(jobOutcomes.companyId, companyId)))
    .returning({ jobId: jobOutcomes.jobId });
  return rows.length > 0;
}

export interface HiringReport {
  /** Over the window: roles with a recorded outcome. */
  filled: number;
  fromSamepath: number;
  elsewhere: number;
  notFilled: number;
  medianDaysToFill: number | null;
  /** Live roles with nobody recorded yet, oldest first, for the "record it" nudge. */
  awaiting: { jobId: string; title: string; hiredInPipeline: number }[];
  invites: InviteStats;
}

const median = (xs: number[]) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const h = Math.floor(s.length / 2);
  const hi = s[h] ?? 0;
  return s.length % 2 ? hi : ((s[h - 1] ?? hi) + hi) / 2;
};
const roundOrNull = (n: number | null) => (n === null ? null : Math.round(n));

/** The team's own numbers: outcomes and outreach over the last `days` days. */
export async function hiringReport(
  db: Db,
  companyId: string,
  { now = new Date(), days = 90, jobIds }: { now?: Date; days?: number; jobIds?: string[] } = {},
): Promise<HiringReport> {
  const since = new Date(now.getTime() - days * DAY);
  const empty = {
    filled: 0,
    fromSamepath: 0,
    elsewhere: 0,
    notFilled: 0,
    medianDaysToFill: null,
    awaiting: [],
  };
  if (!UUID.test(companyId)) return { ...empty, invites: await inviteStats(db, companyId) };
  const scope = jobIds ? (jobIds.length ? inArray(jobs.id, jobIds) : sql`false`) : undefined;
  const rows = await db
    .select({
      outcome: jobOutcomes.outcome,
      recordedAt: jobOutcomes.recordedAt,
      postedAt: jobs.postedAt,
      firstSeenAt: jobs.firstSeenAt,
    })
    .from(jobOutcomes)
    .innerJoin(jobs, eq(jobs.id, jobOutcomes.jobId))
    .where(and(eq(jobOutcomes.companyId, companyId), gte(jobOutcomes.recordedAt, since), scope));
  const filled = rows.filter((r) => r.outcome !== "not_filled");
  // Roles with someone moved to Hired but no outcome recorded: worth a nudge.
  const awaiting = await db
    .select({
      jobId: jobs.id,
      title: jobs.title,
      hired: sql<number>`count(${pipelineEntries.id})::int`,
    })
    .from(jobs)
    .innerJoin(
      pipelineEntries,
      and(eq(pipelineEntries.jobId, jobs.id), eq(pipelineEntries.stage, "hired")),
    )
    .leftJoin(jobOutcomes, eq(jobOutcomes.jobId, jobs.id))
    .where(and(eq(jobs.companyId, companyId), isNull(jobOutcomes.jobId), scope))
    .groupBy(jobs.id, jobs.title, jobs.firstSeenAt)
    .orderBy(jobs.firstSeenAt);
  return {
    filled: filled.length,
    fromSamepath: rows.filter((r) => r.outcome === "samepath").length,
    elsewhere: rows.filter((r) => r.outcome === "elsewhere").length,
    notFilled: rows.filter((r) => r.outcome === "not_filled").length,
    medianDaysToFill: roundOrNull(
      median(
        filled.map((r) => (r.recordedAt.getTime() - (r.postedAt ?? r.firstSeenAt).getTime()) / DAY),
      ),
    ),
    awaiting: awaiting.map((a) => ({ jobId: a.jobId, title: a.title, hiredInPipeline: a.hired })),
    invites: await inviteStats(db, companyId, { now, days }),
  };
}

// --- The public company page ------------------------------------------------------------------

export const ABOUT_MAX = 1000;

export interface CompanyFacts {
  about: string | null;
  /** Share of open roles that list pay, 0–1; null with fewer than 3 open roles. */
  payListed: number | null;
  openRoles: number;
  /** Median hours the hiring team takes to answer a candidate's message; needs 3+ replies. */
  replyHours: number | null;
  /** People hired through samepath in the last year. */
  hiresThroughSamepath: number;
}

/**
 * The few facts a job seeker can rely on, all measured rather than claimed: pay transparency,
 * how quickly the team answers candidates, and hires made here.
 */
export async function companyFacts(
  db: Db,
  companyId: string,
  now = new Date(),
): Promise<CompanyFacts> {
  const none: CompanyFacts = {
    about: null,
    payListed: null,
    openRoles: 0,
    replyHours: null,
    hiresThroughSamepath: 0,
  };
  if (!UUID.test(companyId)) return none;
  const [company] = await db
    .select({ about: companies.about })
    .from(companies)
    .where(eq(companies.id, companyId));
  if (!company) return none;
  const [open] = await db
    .select({
      n: sql<number>`count(*)::int`,
      paid: sql<number>`count(*) filter (where ${jobs.salaryMin} is not null)::int`,
    })
    .from(jobs)
    .where(
      and(
        eq(jobs.companyId, companyId),
        isNull(jobs.closedAt),
        isNull(jobs.hiddenAt),
        sql`(${jobs.reviewStatus} is null or ${jobs.reviewStatus} = 'approved')`,
      ),
    );
  // For each candidate message, the first reply from the team after it.
  const since = new Date(now.getTime() - 180 * DAY).toISOString();
  const replies = await db.execute<{ hours: number }>(sql`
    select extract(epoch from (r.created_at - m.created_at)) / 3600 as hours
    from ${inviteMessages} m
    join ${jobInvites} i on i.id = m.invite_id
    join lateral (
      select created_at from ${inviteMessages} r
      where r.invite_id = m.invite_id and not r.from_candidate and r.created_at > m.created_at
      order by r.created_at limit 1
    ) r on true
    where m.from_candidate and i.company_id = ${companyId} and m.created_at >= ${since}::timestamptz
  `);
  const hours = [...replies].map((r) => Number(r.hours as unknown));
  const [hires] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(jobOutcomes)
    .where(
      and(
        eq(jobOutcomes.companyId, companyId),
        eq(jobOutcomes.outcome, "samepath"),
        gte(jobOutcomes.recordedAt, new Date(now.getTime() - 365 * DAY)),
      ),
    );
  const openRoles = open?.n ?? 0;
  return {
    about: company.about,
    payListed: openRoles >= 3 ? (open?.paid ?? 0) / openRoles : null,
    openRoles,
    replyHours: hours.length >= 3 ? roundOrNull(median(hours)) : null,
    hiresThroughSamepath: hires?.n ?? 0,
  };
}

export type AboutResult = { ok: true } | { ok: false; message: string };

export async function setCompanyAbout(
  db: Db,
  companyId: string,
  text: string,
): Promise<AboutResult> {
  const about = text.replace(/\r\n/g, "\n").trim();
  if (about.length > ABOUT_MAX)
    return { ok: false, message: `Keep it under ${ABOUT_MAX.toLocaleString("en-US")} characters.` };
  if (/https?:\/\//i.test(about))
    return { ok: false, message: "Leave links out. Your website already shows on the page." };
  await db
    .update(companies)
    .set({ about: about || null })
    .where(eq(companies.id, companyId));
  return { ok: true };
}
