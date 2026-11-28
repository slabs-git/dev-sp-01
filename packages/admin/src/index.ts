import { companies, jobs, reports, sources, users, type Db } from "@samepath/db";
import { and, asc, desc, eq, isNotNull, isNull, sql } from "drizzle-orm";
import { z } from "zod";

const UUID = /^[0-9a-f-]{36}$/i;

/** Make or unmake an admin by email (CLI only; there is no web route to grant this). */
export async function setAdmin(db: Db, email: string, admin = true): Promise<boolean> {
  const rows = await db
    .update(users)
    .set({ role: admin ? "admin" : "seeker" })
    .where(sql`lower(${users.email}) = ${email.trim().toLowerCase()}`)
    .returning({ id: users.id });
  return rows.length > 0;
}

export async function isAdmin(db: Db, userId: string): Promise<boolean> {
  const [row] = await db.select({ role: users.role }).from(users).where(eq(users.id, userId));
  return row?.role === "admin";
}

/** Headline counts for the overview. */
export async function overview(db: Db) {
  const [row] = await db.execute<{
    open_jobs: number;
    pending: number;
    open_reports: number;
    failing_sources: number;
    degraded_sources: number;
    users: number;
    companies_claimed: number;
  }>(sql`
    select
      (select count(*)::int from jobs where closed_at is null and hidden_at is null and (review_status is null or review_status = 'approved')) as open_jobs,
      (select count(*)::int from jobs where review_status = 'pending' and hidden_at is null) as pending,
      (select count(*)::int from reports where status = 'open') as open_reports,
      (select count(*)::int from sources where status = 'failing') as failing_sources,
      (select count(*)::int from sources where status = 'degraded') as degraded_sources,
      (select count(*)::int from users where deleted_at is null) as users,
      (select count(distinct company_id)::int from company_members) as companies_claimed
  `);
  return {
    openJobs: row?.open_jobs ?? 0,
    pendingReviews: row?.pending ?? 0,
    openReports: row?.open_reports ?? 0,
    failingSources: row?.failing_sources ?? 0,
    degradedSources: row?.degraded_sources ?? 0,
    users: row?.users ?? 0,
    companiesClaimed: row?.companies_claimed ?? 0,
  };
}

// --- Review queue -------------------------------------------------------------------------------

export async function reviewQueue(db: Db) {
  return db
    .select({
      id: jobs.id,
      title: jobs.title,
      company: companies.name,
      domain: companies.domain,
      location: jobs.location,
      salaryMin: jobs.salaryMin,
      salaryMax: jobs.salaryMax,
      salaryPeriod: jobs.salaryPeriod,
      applyUrl: jobs.applyUrl,
      submittedAt: jobs.firstSeenAt,
    })
    .from(jobs)
    .innerJoin(companies, eq(companies.id, jobs.companyId))
    .where(and(eq(jobs.reviewStatus, "pending"), isNull(jobs.hiddenAt)))
    .orderBy(asc(jobs.firstSeenAt));
}

/** Approve a direct post: it's listed from now, dated today. */
export async function approvePost(db: Db, jobId: string, now = new Date()): Promise<boolean> {
  if (!UUID.test(jobId)) return false;
  const rows = await db
    .update(jobs)
    .set({ reviewStatus: "approved", reviewNote: null, postedAt: now, lastSeenAt: now })
    .where(and(eq(jobs.id, jobId), eq(jobs.reviewStatus, "pending")))
    .returning({ id: jobs.id });
  return rows.length > 0;
}

export const RejectNote = z
  .string()
  .trim()
  .min(5, "Tell the employer what to fix (5+ characters)")
  .max(500);

/** Reject with a note the employer sees on their dashboard. */
export async function rejectPost(db: Db, jobId: string, note: string): Promise<boolean> {
  if (!UUID.test(jobId)) return false;
  const reviewNote = RejectNote.parse(note);
  const rows = await db
    .update(jobs)
    .set({ reviewStatus: "rejected", reviewNote })
    .where(and(eq(jobs.id, jobId), eq(jobs.reviewStatus, "pending")))
    .returning({ id: jobs.id });
  return rows.length > 0;
}

// --- Sources ------------------------------------------------------------------------------------

/** Every feed with its health, worst first. A source not run for 12 hours is "stale". */
export async function sourceHealth(db: Db, now = new Date()) {
  const rows = await db
    .select({
      id: sources.id,
      name: sources.name,
      kind: sources.kind,
      status: sources.status,
      errorCount: sources.errorCount,
      lastRunAt: sources.lastRunAt,
      company: companies.name,
      openJobs: sql<number>`(select count(*)::int from jobs j where j.source_id = ${sources.id} and j.closed_at is null)`,
    })
    .from(sources)
    .leftJoin(companies, eq(companies.id, sources.companyId))
    .orderBy(desc(sources.errorCount), asc(sources.name));
  const staleBefore = now.getTime() - 12 * 3_600_000;
  const rank = { failing: 0, degraded: 1, active: 2, disabled: 3 } as const;
  return rows
    .map((r) => ({
      ...r,
      stale: r.kind !== "direct" && (!r.lastRunAt || r.lastRunAt.getTime() < staleBefore),
    }))
    .sort(
      (a, b) =>
        rank[a.status] - rank[b.status] ||
        Number(b.stale) - Number(a.stale) ||
        a.name.localeCompare(b.name),
    );
}

/** Pause or resume a feed (paused feeds are skipped by ingestion). */
export async function setSourceEnabled(
  db: Db,
  sourceId: string,
  enabled: boolean,
): Promise<boolean> {
  if (!UUID.test(sourceId)) return false;
  const rows = await db
    .update(sources)
    .set({ status: enabled ? "active" : "disabled", errorCount: 0 })
    .where(eq(sources.id, sourceId))
    .returning({ id: sources.id });
  return rows.length > 0;
}

// --- Reports ------------------------------------------------------------------------------------

export const ReportInput = z.object({
  reason: z.enum(["scam", "closed", "wrong_pay", "duplicate", "discriminatory", "other"]),
  details: z.string().trim().max(1000).optional().default(""),
});
export type ReportInput = z.input<typeof ReportInput>;

/** File a report on a listing (the public "Report this job" form, M10). */
export async function fileReport(
  db: Db,
  jobId: string,
  input: ReportInput,
  reporterId?: string | null,
): Promise<boolean> {
  if (!UUID.test(jobId)) return false;
  const r = ReportInput.parse(input);
  const [job] = await db.select({ id: jobs.id }).from(jobs).where(eq(jobs.id, jobId));
  if (!job) return false;
  await db.insert(reports).values({
    jobId,
    reason: r.reason,
    details: r.details || null,
    reporterId: reporterId ?? null,
  });
  return true;
}

export async function openReports(db: Db) {
  return db
    .select({
      id: reports.id,
      reason: reports.reason,
      details: reports.details,
      createdAt: reports.createdAt,
      jobId: jobs.id,
      jobTitle: jobs.title,
      company: companies.name,
      jobHidden: sql<boolean>`${jobs.hiddenAt} is not null`,
      reportsOnJob: sql<number>`(select count(*)::int from reports r2 where r2.job_id = ${jobs.id} and r2.status = 'open')`,
    })
    .from(reports)
    .innerJoin(jobs, eq(jobs.id, reports.jobId))
    .innerJoin(companies, eq(companies.id, jobs.companyId))
    .where(eq(reports.status, "open"))
    .orderBy(asc(reports.createdAt));
}

/**
 * Resolve a report. "remove" takes the listing down and resolves every open report on it;
 * "dismiss" closes just this report.
 */
export async function resolveReport(
  db: Db,
  reportId: string,
  action: "remove" | "dismiss",
  adminId: string,
  now = new Date(),
) {
  if (!UUID.test(reportId)) return false;
  const [report] = await db.select().from(reports).where(eq(reports.id, reportId));
  if (!report || report.status !== "open") return false;
  if (action === "remove") {
    await db
      .update(jobs)
      .set({ hiddenAt: now, hiddenReason: `admin: reported (${report.reason})` })
      .where(eq(jobs.id, report.jobId));
    await db
      .update(reports)
      .set({ status: "resolved", resolvedAt: now, resolvedBy: adminId })
      .where(and(eq(reports.jobId, report.jobId), eq(reports.status, "open")));
  } else {
    await db
      .update(reports)
      .set({ status: "dismissed", resolvedAt: now, resolvedBy: adminId })
      .where(eq(reports.id, reportId));
  }
  return true;
}

// --- Duplicates and removals --------------------------------------------------------------------

/** Open, listed jobs that share a fingerprint (search shows one; this is where to check which). */
export async function duplicateGroups(db: Db, limit = 50) {
  const rows = await db.execute<{
    fingerprint: string;
    title: string;
    company: string;
    copies: number;
    sources: string;
  }>(sql`
    select j.fingerprint, min(j.title) as title, min(c.name) as company, count(*)::int as copies,
      string_agg(distinct s.name, ', ' order by s.name) as sources
    from jobs j join companies c on c.id = j.company_id join sources s on s.id = j.source_id
    where j.closed_at is null and j.hidden_at is null and (j.review_status is null or j.review_status = 'approved')
    group by j.fingerprint having count(*) > 1
    order by copies desc, title
    limit ${limit}
  `);
  return [...rows];
}

/** The duplicate rate the data-quality bar tracks (< 2%). */
export async function duplicateRate(db: Db): Promise<number> {
  const [row] = await db.execute<{ total: number; distinct_fp: number }>(sql`
    select count(*)::int as total, count(distinct fingerprint)::int as distinct_fp from jobs
    where closed_at is null and hidden_at is null and (review_status is null or review_status = 'approved')
  `);
  const total = row?.total ?? 0;
  return total ? (total - (row?.distinct_fp ?? 0)) / total : 0;
}

export async function removedListings(db: Db, limit = 100) {
  return db
    .select({
      id: jobs.id,
      title: jobs.title,
      company: companies.name,
      hiddenAt: jobs.hiddenAt,
      reason: jobs.hiddenReason,
    })
    .from(jobs)
    .innerJoin(companies, eq(companies.id, jobs.companyId))
    .where(isNotNull(jobs.hiddenAt))
    .orderBy(desc(jobs.hiddenAt))
    .limit(limit);
}

/** Take any listing down (admin). Ingestion won't bring it back. */
export async function removeJob(
  db: Db,
  jobId: string,
  reason: string,
  now = new Date(),
): Promise<boolean> {
  if (!UUID.test(jobId)) return false;
  const rows = await db
    .update(jobs)
    .set({ hiddenAt: now, hiddenReason: `admin: ${reason.slice(0, 200)}` })
    .where(eq(jobs.id, jobId))
    .returning({ id: jobs.id });
  return rows.length > 0;
}

export async function restoreJob(db: Db, jobId: string): Promise<boolean> {
  if (!UUID.test(jobId)) return false;
  const rows = await db
    .update(jobs)
    .set({ hiddenAt: null, hiddenReason: null })
    .where(eq(jobs.id, jobId))
    .returning({ id: jobs.id });
  return rows.length > 0;
}
