/**
 * Closing the loop with applicants. When someone applies on samepath, each stage move on the
 * employer's board becomes an update they can see, a pass sends a kind close-out, and companies
 * that answer quickly earn a badge on their listings. Notes, votes and pass reasons stay private.
 */
import { applications, jobs, pipelineEntries, pipelineEvents, type Db } from "@samepath/db";
import { and, eq, gte, inArray, lt, sql } from "drizzle-orm";
import { OPEN_STAGES, STALE_DAYS } from "./pipeline.js";
import type { Stage } from "./insights.js";

const UUID = /^[0-9a-f-]{36}$/i;
const DAY = 86_400_000;

/** What an applicant is told about each stage. Sourcing stages are never shown to them. */
export const APPLICANT_STAGE: Partial<Record<Stage, { label: string; line: string }>> = {
  applied: { label: "Received", line: "Your application is with the team." },
  screening: { label: "In review", line: "The team is reviewing your application." },
  interviewing: { label: "Interviewing", line: "You’re in the interview stage." },
  offer: { label: "Offer", line: "The team is preparing an offer." },
  hired: { label: "Hired", line: "You got the role. Congratulations." },
  passed: {
    label: "Not moving forward",
    line: "The team has decided not to move forward this time. Thank you for applying.",
  },
};

/** The tracker stage on the applicant's own list that matches a board stage. */
const TRACKER_STAGE: Partial<
  Record<Stage, "applied" | "interviewing" | "offer" | "hired" | "rejected">
> = {
  applied: "applied",
  screening: "applied",
  interviewing: "interviewing",
  offer: "offer",
  hired: "hired",
  passed: "rejected",
};

export interface ApplicantUpdate {
  userId: string;
  jobId: string;
  jobTitle: string;
  stage: Stage;
  label: string;
  line: string;
}

/**
 * After a stage move: what to tell the applicant, and their own tracker brought in step. Returns
 * null for people the team sourced (they never applied, so there is nothing to update) and for
 * stages applicants don't see.
 */
export async function applicantUpdate(
  db: Db,
  input: { companyId: string; jobId: string; userId: string },
  now = new Date(),
): Promise<ApplicantUpdate | null> {
  if (!UUID.test(input.jobId) || !UUID.test(input.userId) || !UUID.test(input.companyId))
    return null;
  const [entry] = await db
    .select({
      stage: pipelineEntries.stage,
      source: pipelineEntries.source,
      title: jobs.title,
    })
    .from(pipelineEntries)
    .innerJoin(jobs, eq(jobs.id, pipelineEntries.jobId))
    .where(
      and(
        eq(pipelineEntries.companyId, input.companyId),
        eq(pipelineEntries.jobId, input.jobId),
        eq(pipelineEntries.userId, input.userId),
      ),
    );
  if (!entry || entry.source !== "applied") return null;
  const stage = entry.stage as Stage;
  const shown = APPLICANT_STAGE[stage];
  const tracker = TRACKER_STAGE[stage];
  if (!shown || !tracker) return null;
  await db
    .update(applications)
    .set({ stage: tracker, updatedAt: now })
    .where(and(eq(applications.userId, input.userId), eq(applications.jobId, input.jobId)));
  return {
    userId: input.userId,
    jobId: input.jobId,
    jobTitle: entry.title,
    stage,
    label: shown.label,
    line: shown.line,
  };
}

export interface ApplicantStatus {
  label: string;
  line: string;
  /** When the team last moved them. */
  at: Date;
  closed: boolean;
}

/** Where each of a person's samepath applications really stands, by job. */
export async function applicantStatuses(
  db: Db,
  userId: string,
): Promise<Map<string, ApplicantStatus>> {
  const out = new Map<string, ApplicantStatus>();
  if (!UUID.test(userId)) return out;
  const rows = await db
    .select({
      jobId: pipelineEntries.jobId,
      stage: pipelineEntries.stage,
      at: pipelineEntries.stageChangedAt,
    })
    .from(pipelineEntries)
    .where(and(eq(pipelineEntries.userId, userId), eq(pipelineEntries.source, "applied")));
  for (const r of rows) {
    const shown = APPLICANT_STAGE[r.stage as Stage];
    if (!shown) continue;
    out.set(r.jobId, {
      ...shown,
      at: r.at,
      closed: r.stage === "hired" || r.stage === "passed",
    });
  }
  return out;
}

/** People per role who have sat in one open stage longer than STALE_DAYS: they're waiting on you. */
export async function waitingCounts(
  db: Db,
  companyId: string,
  opts: { jobIds?: string[] } = {},
  now = new Date(),
): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  if (!UUID.test(companyId) || (opts.jobIds && !opts.jobIds.length)) return out;
  const rows = await db
    .select({ jobId: pipelineEntries.jobId, n: sql<number>`count(*)::int` })
    .from(pipelineEntries)
    .where(
      and(
        eq(pipelineEntries.companyId, companyId),
        inArray(pipelineEntries.stage, [...OPEN_STAGES]),
        // Whole days, as on the board: flagged once they pass STALE_DAYS full days.
        lt(pipelineEntries.stageChangedAt, new Date(now.getTime() - (STALE_DAYS + 1) * DAY)),
        opts.jobIds ? inArray(pipelineEntries.jobId, opts.jobIds) : undefined,
      ),
    )
    .groupBy(pipelineEntries.jobId);
  for (const r of rows) out.set(r.jobId, r.n);
  return out;
}

/** A first answer within this many days counts as "within a week". */
export const REPLY_DAYS = 7;
/** How far back the badge looks, how many applications it needs, and the share answered in time. */
export const REPLY_WINDOW_DAYS = 90;
export const REPLY_MIN_APPLICATIONS = 3;
export const REPLY_SHARE = 0.9;

export interface ReplyRecord {
  /** Applications old enough to judge, or already answered. */
  judged: number;
  /** Of those, answered within REPLY_DAYS. */
  onTime: number;
  /** The company has earned "Replies within a week". */
  badge: boolean;
}

/**
 * How quickly a company answers people who apply on samepath. An answer is the first move out of
 * "New", whichever way it goes. Earned from behaviour and lost the same way: nobody can buy it.
 */
export async function replyRecord(
  db: Db,
  companyId: string,
  now = new Date(),
): Promise<ReplyRecord> {
  const none = { judged: 0, onTime: 0, badge: false };
  if (!UUID.test(companyId)) return none;
  const since = new Date(now.getTime() - REPLY_WINDOW_DAYS * DAY);
  const [applied, answers] = await Promise.all([
    db
      .select({
        jobId: pipelineEntries.jobId,
        userId: pipelineEntries.userId,
      })
      .from(pipelineEntries)
      .where(and(eq(pipelineEntries.companyId, companyId), eq(pipelineEntries.source, "applied"))),
    db
      .select({
        jobId: pipelineEvents.jobId,
        userId: pipelineEvents.userId,
        from: pipelineEvents.fromStage,
        to: pipelineEvents.toStage,
        at: pipelineEvents.at,
      })
      .from(pipelineEvents)
      .where(and(eq(pipelineEvents.companyId, companyId), gte(pipelineEvents.at, since)))
      .orderBy(pipelineEvents.at),
  ]);
  const key = (r: { jobId: string; userId: string }) => `${r.jobId}:${r.userId}`;
  const isApplicant = new Set(applied.map(key));
  const appliedAt = new Map<string, Date>();
  const answeredAt = new Map<string, Date>();
  for (const e of answers) {
    const k = key(e);
    if (!isApplicant.has(k)) continue;
    if (e.to === "applied" && !appliedAt.has(k)) appliedAt.set(k, e.at);
    else if (e.from === "applied" && appliedAt.has(k) && !answeredAt.has(k))
      answeredAt.set(k, e.at);
  }
  let judged = 0;
  let onTime = 0;
  for (const [k, at] of appliedAt) {
    const answered = answeredAt.get(k);
    const due = at.getTime() + REPLY_DAYS * DAY;
    if (!answered && now.getTime() <= due) continue; // still inside the week: too early to judge
    judged++;
    if (answered && answered.getTime() <= due) onTime++;
  }
  return {
    judged,
    onTime,
    badge: judged >= REPLY_MIN_APPLICATIONS && onTime / judged >= REPLY_SHARE,
  };
}
