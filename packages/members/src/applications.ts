import { applications, companies, events, jobs, type Db } from "@samepath/db";
import { and, asc, desc, eq, gte, inArray, isNull, notInArray, sql } from "drizzle-orm";
import { z } from "zod";
import type { SavedJob } from "./saved-jobs.js";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Stages in the order an application moves through them. */
export const APPLICATION_STAGES = [
  "applied",
  "interviewing",
  "offer",
  "hired",
  "rejected",
  "withdrawn",
] as const;
export const ApplicationStage = z.enum(APPLICATION_STAGES);
export type ApplicationStage = z.infer<typeof ApplicationStage>;

export const STAGE_LABEL: Record<ApplicationStage, string> = {
  applied: "Applied",
  interviewing: "Interviewing",
  offer: "Offer",
  hired: "Hired",
  rejected: "Not selected",
  withdrawn: "Withdrawn",
};

/** Stages where nothing more is expected; these sort below the active ones. */
export const CLOSED_STAGES: ReadonlySet<ApplicationStage> = new Set([
  "hired",
  "rejected",
  "withdrawn",
]);

export const MAX_NOTE_LENGTH = 500;
export const ApplicationNote = z
  .string()
  .trim()
  .max(MAX_NOTE_LENGTH)
  .transform((s) => s || null);

/** How far back an Apply click still prompts "Did you apply?". */
export const CONFIRM_WINDOW_DAYS = 14;

/** Mark a job as applied (idempotent: an existing entry keeps its stage). False for unknown jobs. */
export async function markApplied(db: Db, userId: string, jobId: string): Promise<boolean> {
  if (!UUID.test(jobId)) return false;
  const [job] = await db.select({ id: jobs.id }).from(jobs).where(eq(jobs.id, jobId));
  if (!job) return false;
  await db.insert(applications).values({ userId, jobId }).onConflictDoNothing();
  return true;
}

/** Move an application to a stage, and optionally replace its note. False if it isn't tracked. */
export async function updateApplication(
  db: Db,
  userId: string,
  jobId: string,
  change: { stage: ApplicationStage; note?: string | null },
): Promise<boolean> {
  if (!UUID.test(jobId)) return false;
  const rows = await db
    .update(applications)
    .set({
      stage: change.stage,
      ...(change.note !== undefined ? { note: change.note } : {}),
      updatedAt: new Date(),
    })
    .where(and(eq(applications.userId, userId), eq(applications.jobId, jobId)))
    .returning({ jobId: applications.jobId });
  return rows.length > 0;
}

/** Replace the private note on a tracked application; null clears it. False if it isn't tracked. */
export async function setApplicationNote(
  db: Db,
  userId: string,
  jobId: string,
  note: string | null,
): Promise<boolean> {
  if (!UUID.test(jobId)) return false;
  const rows = await db
    .update(applications)
    .set({ note, updatedAt: new Date() })
    .where(and(eq(applications.userId, userId), eq(applications.jobId, jobId)))
    .returning({ jobId: applications.jobId });
  return rows.length > 0;
}

export async function removeApplication(db: Db, userId: string, jobId: string): Promise<void> {
  if (!UUID.test(jobId)) return;
  await db
    .delete(applications)
    .where(and(eq(applications.userId, userId), eq(applications.jobId, jobId)));
}

export interface ApplicationStatus {
  stage: ApplicationStage;
  note: string | null;
  /** The next interview's day as YYYY-MM-DD, if the person noted one. */
  interviewOn: string | null;
  appliedAt: Date;
  updatedAt: Date;
}

/** The tracker entry for one job, or undefined if the person hasn't marked it. */
export async function getApplication(
  db: Db,
  userId: string,
  jobId: string,
): Promise<ApplicationStatus | undefined> {
  if (!UUID.test(jobId)) return undefined;
  const [row] = await db
    .select({
      stage: applications.stage,
      note: applications.note,
      interviewOn: applications.interviewOn,
      appliedAt: applications.appliedAt,
      updatedAt: applications.updatedAt,
    })
    .from(applications)
    .where(and(eq(applications.userId, userId), eq(applications.jobId, jobId)));
  return row;
}

/** Whether the person clicked Apply on this job recently, so the job page can ask if they applied. */
export async function clickedApply(
  db: Db,
  userId: string,
  jobId: string,
  now = new Date(),
): Promise<boolean> {
  if (!UUID.test(jobId)) return false;
  const since = new Date(now.getTime() - CONFIRM_WINDOW_DAYS * 86_400_000);
  const [row] = await db
    .select({ id: events.id })
    .from(events)
    .where(
      and(
        eq(events.userId, userId),
        eq(events.jobId, jobId),
        eq(events.type, "apply_click"),
        gte(events.at, since),
      ),
    )
    .limit(1);
  return !!row;
}

const jobFields = {
  id: jobs.id,
  title: jobs.title,
  companyName: companies.name,
  companyDomain: companies.domain,
  companySize: companies.sizeBand,
  companyStage: companies.stage,
  location: jobs.location,
  remoteType: jobs.remoteType,
  seniority: jobs.seniority,
  employmentType: jobs.employmentType,
  salaryMin: jobs.salaryMin,
  salaryMax: jobs.salaryMax,
  salaryCurrency: jobs.salaryCurrency,
  salaryPeriod: jobs.salaryPeriod,
  postedAt: jobs.postedAt,
  closedAt: jobs.closedAt,
};

export type TrackedJob = Omit<SavedJob, "savedAt"> & ApplicationStatus;

/** Everything the person is tracking: active stages first, then most recently updated. */
export async function listApplications(db: Db, userId: string): Promise<TrackedJob[]> {
  const rows = await db
    .select({
      ...jobFields,
      stage: applications.stage,
      note: applications.note,
      interviewOn: applications.interviewOn,
      appliedAt: applications.appliedAt,
      updatedAt: applications.updatedAt,
    })
    .from(applications)
    .innerJoin(jobs, eq(jobs.id, applications.jobId))
    .innerJoin(companies, eq(companies.id, jobs.companyId))
    .where(eq(applications.userId, userId))
    .orderBy(desc(applications.updatedAt));
  const closed = (r: TrackedJob) => (CLOSED_STAGES.has(r.stage) ? 1 : 0);
  return rows.sort((a, b) => closed(a) - closed(b));
}

export type ApplyClick = Omit<SavedJob, "savedAt"> & { clickedAt: Date };

/**
 * Jobs the person clicked Apply on in the last two weeks but hasn't marked as applied, newest
 * first. Built from the Apply clicks already recorded for employer stats.
 */
export async function applyClicksToConfirm(
  db: Db,
  userId: string,
  now = new Date(),
  limit = 10,
): Promise<ApplyClick[]> {
  const since = new Date(now.getTime() - CONFIRM_WINDOW_DAYS * 86_400_000);
  const clickedAt = sql<Date>`max(${events.at})`.mapWith(events.at);
  return db
    .select({ ...jobFields, clickedAt })
    .from(events)
    .innerJoin(jobs, eq(jobs.id, events.jobId))
    .innerJoin(companies, eq(companies.id, jobs.companyId))
    .leftJoin(
      applications,
      and(eq(applications.userId, userId), eq(applications.jobId, events.jobId)),
    )
    .where(
      and(
        eq(events.userId, userId),
        eq(events.type, "apply_click"),
        gte(events.at, since),
        isNull(applications.jobId),
        isNull(jobs.hiddenAt),
      ),
    )
    .groupBy(jobs.id, companies.id)
    .orderBy(desc(clickedAt))
    .limit(limit);
}

/** Days with no change after which an application still at "Applied" gets a follow-up nudge. */
export const FOLLOW_UP_DAYS = 7;

/**
 * Whole days an application has sat at "Applied" with no update, once that reaches
 * FOLLOW_UP_DAYS; null when no nudge is due (any later stage, or still recent).
 */
export function followUpDue(
  a: { stage: ApplicationStage; updatedAt: Date },
  now = new Date(),
): number | null {
  if (a.stage !== "applied") return null;
  const days = Math.floor((now.getTime() - a.updatedAt.getTime()) / 86_400_000);
  return days >= FOLLOW_UP_DAYS ? days : null;
}

/** A short, polite check-in the person can copy into an email. Skills first; never mentions pay. */
export function followUpNote(a: { title: string; companyName: string; appliedAt: Date }): string {
  const on = new Intl.DateTimeFormat("en-US", {
    month: "long",
    day: "numeric",
    timeZone: "UTC",
  }).format(a.appliedAt);
  return [
    "Hi,",
    `I applied for the ${a.title} role at ${a.companyName} on ${on} and wanted to check in. I'm still very interested and would be glad to share more about my work or answer any questions.`,
    "Thank you for your time.",
  ].join("\n\n");
}

/** The views of the Applications tab: everything, still in play, interviewing, or finished. */
export const APPLICATION_FILTERS = ["all", "active", "interviewing", "closed"] as const;
export type ApplicationFilter = (typeof APPLICATION_FILTERS)[number];
export const APPLICATION_FILTER_LABEL: Record<ApplicationFilter, string> = {
  all: "All",
  active: "Active",
  interviewing: "Interviewing",
  closed: "Closed",
};

/** A `show=` value from the URL, falling back to everything. */
export const parseApplicationFilter = (v: unknown): ApplicationFilter =>
  APPLICATION_FILTERS.find((f) => f === v) ?? "all";

/** Whether an application at this stage belongs in this view. */
export function inApplicationFilter(stage: ApplicationStage, filter: ApplicationFilter): boolean {
  if (filter === "all") return true;
  if (filter === "interviewing") return stage === "interviewing";
  return CLOSED_STAGES.has(stage) === (filter === "closed");
}

/**
 * One line over the Applications list: where the active ones stand, e.g. "3 waiting to hear back
 * (2 for over a week) · 1 interviewing · 1 offer". Null when nothing is active.
 */
export function applicationSummary(
  apps: { stage: ApplicationStage; updatedAt: Date }[],
  now = new Date(),
): string | null {
  const count = (s: ApplicationStage) => apps.filter((a) => a.stage === s).length;
  const waiting = count("applied");
  const overdue = apps.filter((a) => followUpDue(a, now) !== null).length;
  const parts: string[] = [];
  if (waiting)
    parts.push(
      `${String(waiting)} waiting to hear back${overdue ? ` (${String(overdue)} for over a week)` : ""}`,
    );
  if (count("interviewing")) parts.push(`${String(count("interviewing"))} interviewing`);
  const offers = count("offer");
  if (offers) parts.push(`${String(offers)} ${offers === 1 ? "offer" : "offers"}`);
  return parts.length ? parts.join(" · ") : null;
}

/** Where each of these jobs stands in the person's tracker, for marking result cards. */
export async function applicationStages(
  db: Db,
  userId: string,
  jobIds: string[],
): Promise<Map<string, ApplicationStage>> {
  const ids = jobIds.filter((id) => UUID.test(id));
  if (!ids.length) return new Map();
  const rows = await db
    .select({ jobId: applications.jobId, stage: applications.stage })
    .from(applications)
    .where(and(eq(applications.userId, userId), inArray(applications.jobId, ids)));
  return new Map(rows.map((r) => [r.jobId, r.stage]));
}

/** Quote a cell, and stop spreadsheet apps reading it as a formula. */
function csvCell(value: string): string {
  const v = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[",\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
}

const isoDay = (d: Date) => d.toISOString().slice(0, 10);

export const APPLICATIONS_CSV_HEADER = [
  "Job title",
  "Company",
  "Location",
  "Stage",
  "Applied",
  "Last update",
  "Interview",
  "Job status",
  "Note",
  "Link",
] as const;

/**
 * The person's own tracker as CSV, in the order the Applications tab shows it, for keeping in a
 * spreadsheet. `link` turns a row into the job's full Samepath URL.
 */
export function applicationsCsv<
  T extends Pick<
    TrackedJob,
    | "title"
    | "companyName"
    | "location"
    | "stage"
    | "appliedAt"
    | "updatedAt"
    | "interviewOn"
    | "closedAt"
    | "note"
  >,
>(rows: readonly T[], link: (row: T) => string): string {
  const lines = [APPLICATIONS_CSV_HEADER.join(",")];
  for (const r of rows) {
    lines.push(
      [
        r.title,
        r.companyName,
        r.location ?? "",
        STAGE_LABEL[r.stage],
        isoDay(r.appliedAt),
        isoDay(r.updatedAt),
        r.interviewOn ?? "",
        r.closedAt ? "Closed" : "Open",
        r.note ?? "",
        link(r),
      ]
        .map(csvCell)
        .join(","),
    );
  }
  return `${lines.join("\r\n")}\r\n`;
}

/** A calendar day as YYYY-MM-DD that really exists (no Feb 30). */
export const InterviewDay = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((v) => {
    const t = Date.parse(`${v}T00:00:00Z`);
    return !Number.isNaN(t) && new Date(t).toISOString().slice(0, 10) === v;
  }, "Not a real day");

/** Note or clear the day of the next interview. False if the job isn't tracked or the day is bad. */
export async function setInterviewDay(
  db: Db,
  userId: string,
  jobId: string,
  day: string | null,
): Promise<boolean> {
  if (!UUID.test(jobId)) return false;
  if (day !== null && !InterviewDay.safeParse(day).success) return false;
  const rows = await db
    .update(applications)
    .set({ interviewOn: day, updatedAt: new Date() })
    .where(and(eq(applications.userId, userId), eq(applications.jobId, jobId)))
    .returning({ jobId: applications.jobId });
  return rows.length > 0;
}

export interface UpcomingInterview {
  id: string;
  title: string;
  companyName: string;
  interviewOn: string;
}

/**
 * The next few interviews the person noted, soonest first: today or later, on applications that
 * are still open. `today` is a YYYY-MM-DD day in the person's time zone.
 */
export async function upcomingInterviews(
  db: Db,
  userId: string,
  today: string,
  limit = 3,
): Promise<UpcomingInterview[]> {
  if (!InterviewDay.safeParse(today).success) return [];
  const rows = await db
    .select({
      id: jobs.id,
      title: jobs.title,
      companyName: companies.name,
      interviewOn: applications.interviewOn,
    })
    .from(applications)
    .innerJoin(jobs, eq(jobs.id, applications.jobId))
    .innerJoin(companies, eq(companies.id, jobs.companyId))
    .where(
      and(
        eq(applications.userId, userId),
        gte(applications.interviewOn, today),
        notInArray(applications.stage, [...CLOSED_STAGES]),
      ),
    )
    .orderBy(asc(applications.interviewOn), asc(jobs.title))
    .limit(limit);
  return rows.flatMap((r) => (r.interviewOn ? [{ ...r, interviewOn: r.interviewOn }] : []));
}

const longDay = new Intl.DateTimeFormat("en-US", {
  weekday: "short",
  month: "short",
  day: "numeric",
  timeZone: "UTC",
});

/**
 * A short line about an upcoming interview: "Interview today", "Interview tomorrow", "Interview in
 * 3 days (Tue, Dec 29)" up to two weeks out, then "Interview on Mon, Jan 18". Null once the day
 * has passed or when none is noted. `today` is YYYY-MM-DD in the reader's calendar.
 */
export function interviewNote(day: string | null, today: string): string | null {
  if (!day) return null;
  const at = Date.parse(`${day}T00:00:00Z`);
  const days = Math.round((at - Date.parse(`${today}T00:00:00Z`)) / 86_400_000);
  if (Number.isNaN(days) || days < 0) return null;
  const when = longDay.format(at);
  if (days === 0) return "Interview today";
  if (days === 1) return `Interview tomorrow (${when})`;
  if (days <= 14) return `Interview in ${days} days (${when})`;
  return `Interview on ${when}`;
}
