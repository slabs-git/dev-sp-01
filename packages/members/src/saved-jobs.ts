import { companies, events, jobs, savedJobs, type Db } from "@samepath/db";
import { and, desc, eq, inArray } from "drizzle-orm";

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
