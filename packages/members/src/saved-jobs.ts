import { companies, events, jobs, savedJobs, type Db } from "@samepath/db";
import { and, desc, eq, gte, inArray, isNull, or, sql } from "drizzle-orm";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Save a job (idempotent) and record a "save" event for employer stats. Returns false for unknown jobs. */
export async function saveJob(db: Db, userId: string, jobId: string): Promise<boolean> {
  if (!UUID.test(jobId)) return false;
  const [job] = await db.select({ id: jobs.id }).from(jobs).where(eq(jobs.id, jobId));
  if (!job) return false;
  const inserted = await db
    .insert(savedJobs)
    .values({ userId, jobId })
    .onConflictDoNothing()
    .returning();
  if (inserted.length) await db.insert(events).values({ userId, jobId, type: "save" });
  return true;
}

export async function unsaveJob(db: Db, userId: string, jobId: string): Promise<void> {
  if (!UUID.test(jobId)) return;
  await db.delete(savedJobs).where(and(eq(savedJobs.userId, userId), eq(savedJobs.jobId, jobId)));
}

/** Which of these jobs the user has saved (for rendering save buttons on a results page). */
export async function savedJobIds(db: Db, userId: string, jobIds: string[]): Promise<Set<string>> {
  const ids = jobIds.filter((id) => UUID.test(id));
  if (!ids.length) return new Set();
  const rows = await db
    .select({ jobId: savedJobs.jobId })
    .from(savedJobs)
    .where(and(eq(savedJobs.userId, userId), inArray(savedJobs.jobId, ids)));
  return new Set(rows.map((r) => r.jobId));
}

export interface SavedJob {
  id: string;
  title: string;
  companyName: string;
  companyDomain: string;
  companySize: string | null;
  companyStage: string | null;
  location: string | null;
  remoteType: string;
  seniority: string;
  employmentType: string;
  salaryMin: number | null;
  salaryMax: number | null;
  salaryCurrency: string | null;
  salaryPeriod: string | null;
  postedAt: Date | null;
  closedAt: Date | null;
  savedAt: Date;
}

/** Saved jobs, newest save first. Closed jobs stay listed (marked) for 30 days after closing. */
export async function listSavedJobs(db: Db, userId: string, now = new Date()): Promise<SavedJob[]> {
  const rows = await db
    .select({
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
      savedAt: savedJobs.createdAt,
    })
    .from(savedJobs)
    .innerJoin(jobs, eq(jobs.id, savedJobs.jobId))
    .innerJoin(companies, eq(companies.id, jobs.companyId))
    .where(eq(savedJobs.userId, userId))
    .orderBy(desc(savedJobs.createdAt));
  const cutoff = now.getTime() - 30 * 86_400_000;
  return rows.filter((r) => !r.closedAt || r.closedAt.getTime() >= cutoff);
}

export const RECENT_VIEW_DAYS = 30;

export interface RecentJob {
  id: string;
  title: string;
  companyName: string;
  viewedAt: Date;
}

/**
 * Jobs this person opened in the last 30 days, most recent first, each once. Only jobs still
 * open and listed: a closed or removed one is no use to go back to.
 */
export async function recentlyViewed(
  db: Db,
  userId: string,
  { limit = 5, now = new Date() }: { limit?: number; now?: Date } = {},
): Promise<RecentJob[]> {
  if (!UUID.test(userId)) return [];
  const since = new Date(now.getTime() - RECENT_VIEW_DAYS * 86_400_000);
  const viewedAt = sql<Date>`max(${events.at})`.mapWith((v: string | Date) => new Date(v));
  return db
    .select({ id: jobs.id, title: jobs.title, companyName: companies.name, viewedAt })
    .from(events)
    .innerJoin(jobs, eq(jobs.id, events.jobId))
    .innerJoin(companies, eq(companies.id, jobs.companyId))
    .where(
      and(
        eq(events.userId, userId),
        eq(events.type, "view"),
        gte(events.at, since),
        isNull(jobs.closedAt),
        isNull(jobs.hiddenAt),
        or(isNull(jobs.reviewStatus), eq(jobs.reviewStatus, "approved")),
      ),
    )
    .groupBy(jobs.id, companies.name)
    .orderBy(desc(sql`max(${events.at})`))
    .limit(limit);
}

/** The most saved jobs the compare view shows side by side. */
export const MAX_COMPARE = 3;

/**
 * The job ids to compare, from `?id=a&id=b` or `?ids=a,b`: valid ids only, no repeats, at most
 * MAX_COMPARE, in the order given.
 */
export function parseCompareIds(raw: string | string[] | undefined): string[] {
  const parts = (Array.isArray(raw) ? raw : raw ? [raw] : []).flatMap((r) => r.split(","));
  const out: string[] = [];
  for (const p of parts) {
    const id = p.trim().toLowerCase();
    if (UUID.test(id) && !out.includes(id)) out.push(id);
    if (out.length === MAX_COMPARE) break;
  }
  return out;
}

/** What the compare view needs to size up each saved job's skills: must-haves and the text. */
export async function savedJobTexts(
  db: Db,
  userId: string,
  jobIds: string[],
): Promise<Map<string, { mustHaveSkills: string[]; text: string }>> {
  const ids = jobIds.filter((id) => UUID.test(id));
  if (!ids.length) return new Map();
  const rows = await db
    .select({
      id: jobs.id,
      title: jobs.title,
      descriptionHtml: jobs.descriptionHtml,
      mustHaveSkills: jobs.mustHaveSkills,
    })
    .from(savedJobs)
    .innerJoin(jobs, eq(jobs.id, savedJobs.jobId))
    .where(and(eq(savedJobs.userId, userId), inArray(savedJobs.jobId, ids)));
  return new Map(
    rows.map((r) => [
      r.id,
      { mustHaveSkills: r.mustHaveSkills, text: `${r.title}\n${r.descriptionHtml}` },
    ]),
  );
}
