/**
 * Building blocks for the home feed: recent jobs to match against a profile, jobs by id in a chosen
 * order, what's trending this week, and companies that are hiring right now.
 */
import { companies, events, hiddenCompanies, jobs, type Db } from "@samepath/db";
import { sql } from "drizzle-orm";
import type { JobSummary } from "./queries.js";

const LISTED = sql`${jobs.hiddenAt} is null and (${jobs.reviewStatus} is null or ${jobs.reviewStatus} = 'approved') and ${jobs.closedAt} is null`;
const at = (d: Date) => sql`${d.toISOString()}::timestamptz`;
const DAY = 86_400_000;

/** Leaves out companies the member hid; nothing when there's no member. */
const notHidden = (hiddenBy?: string) =>
  hiddenBy
    ? sql` and not exists (select 1 from ${hiddenCompanies} where ${hiddenCompanies.userId} = ${hiddenBy} and ${hiddenCompanies.companyId} = ${jobs.companyId})`
    : sql``;

/** Open jobs first seen recently, one per fingerprint, with their text for skill matching. */
export async function recentJobsWithText(
  db: Db,
  {
    now = new Date(),
    days = 14,
    limit = 500,
    hiddenBy,
  }: { now?: Date; days?: number; limit?: number; hiddenBy?: string | undefined } = {},
): Promise<{ id: string; text: string; firstSeenAt: Date }[]> {
  // Dedupe first, then take the newest: a limit on the distinct-on query itself would keep the
  // first fingerprints in hash order, not the most recent jobs.
  const rows = await db.execute<{ id: string; text: string; first_seen_at: string }>(sql`
    select id, text, first_seen_at from (
      select distinct on (${jobs.fingerprint}) ${jobs.id} as id, ${jobs.title} || E'\\n' || ${jobs.descriptionText} as text, ${jobs.firstSeenAt} as first_seen_at
      from ${jobs}
      where ${LISTED} and ${jobs.firstSeenAt} >= ${at(new Date(now.getTime() - days * DAY))}${notHidden(hiddenBy)}
      order by ${jobs.fingerprint}, ${jobs.firstSeenAt} desc
    ) recent
    order by first_seen_at desc
    limit ${limit}
  `);
  return rows.map((r) => ({ id: r.id, text: r.text, firstSeenAt: new Date(r.first_seen_at) }));
}

/** Title and description text for the given ids, for reading the skills each one names. */
export async function jobTextsByIds(db: Db, ids: string[]): Promise<Map<string, string>> {
  if (!ids.length) return new Map();
  const rows = await db.execute<{ id: string; text: string }>(sql`
    select ${jobs.id} as id, ${jobs.title} || E'\\n' || coalesce(${jobs.descriptionText}, '') as text
    from ${jobs}
    where ${jobs.id} in ${ids}
  `);
  return new Map(rows.map((r) => [r.id, r.text]));
}

/** Job summaries for the given ids, in the same order (missing or closed ones are skipped). */
export async function jobSummariesByIds(db: Db, ids: string[]): Promise<JobSummary[]> {
  if (!ids.length) return [];
  const rows = await db.execute<JobSummary>(sql`
    select ${jobs.id} as id, ${jobs.title} as title, ${companies.name} as "companyName", ${companies.domain} as "companyDomain",
      ${companies.sizeBand} as "companySize", ${companies.stage} as "companyStage",
      ${jobs.location} as location, ${jobs.remoteType} as "remoteType", ${jobs.seniority} as seniority,
      ${jobs.employmentType} as "employmentType", ${jobs.visaSponsorship} as "visaSponsorship", ${jobs.salaryMin} as "salaryMin", ${jobs.salaryMax} as "salaryMax",
      ${jobs.salaryCurrency} as "salaryCurrency", ${jobs.salaryPeriod} as "salaryPeriod", ${jobs.postedAt} as "postedAt"
    from ${jobs} join ${companies} on ${companies.id} = ${jobs.companyId}
    where ${LISTED} and ${jobs.id} in ${ids}
  `);
  const byId = new Map(
    rows.map((r) => [r.id, { ...r, postedAt: r.postedAt ? new Date(r.postedAt) : null }]),
  );
  return ids.map((id) => byId.get(id)).filter((j): j is JobSummary => !!j);
}

/** What people are saving, opening and applying to this week. */
export async function trendingJobs(
  db: Db,
  {
    now = new Date(),
    limit = 20,
    offset = 0,
    hiddenBy,
  }: { now?: Date; limit?: number; offset?: number; hiddenBy?: string | undefined } = {},
): Promise<{ job: JobSummary; saves: number }[]> {
  const rows = await db.execute<{ id: string; saves: number; score: number }>(sql`
    select ${events.jobId} as id,
      (count(*) filter (where ${events.type} = 'save'))::int as saves,
      (count(*) filter (where ${events.type} = 'save') * 3 + count(*) filter (where ${events.type} = 'apply_click') * 2 + count(*) filter (where ${events.type} = 'view'))::int as score
    from ${events} join ${jobs} on ${jobs.id} = ${events.jobId}
    where ${events.at} >= ${at(new Date(now.getTime() - 7 * DAY))} and ${LISTED}${notHidden(hiddenBy)}
    group by ${events.jobId}
    order by score desc, ${events.jobId}
    limit ${limit} offset ${offset}
  `);
  const summaries = await jobSummariesByIds(
    db,
    rows.map((r) => r.id),
  );
  const saves = new Map(rows.map((r) => [r.id, r.saves]));
  return summaries.map((job) => ({ job, saves: saves.get(job.id) ?? 0 }));
}

export interface CompanyMoment {
  name: string;
  domain: string;
  count: number;
  titles: string[];
  verified: boolean;
}

/** Companies that opened two or more roles this week, busiest first. */
export async function companyMoments(
  db: Db,
  {
    now = new Date(),
    limit = 3,
    hiddenBy,
  }: { now?: Date; limit?: number; hiddenBy?: string | undefined } = {},
): Promise<CompanyMoment[]> {
  const rows = await db.execute<{
    name: string;
    domain: string;
    count: number;
    titles: string[];
    verified: boolean;
  }>(sql`
    select ${companies.name} as name, ${companies.domain} as domain, count(*)::int as count,
      (array_agg(${jobs.title} order by ${jobs.firstSeenAt} desc))[1:3] as titles,
      ${companies.verifiedAt} is not null as verified
    from ${jobs} join ${companies} on ${companies.id} = ${jobs.companyId}
    where ${LISTED} and ${jobs.firstSeenAt} >= ${at(new Date(now.getTime() - 7 * DAY))}${notHidden(hiddenBy)}
    group by ${companies.id}
    having count(*) >= 2
    order by count desc, ${companies.name}
    limit ${limit}
  `);
  return rows.map((r) => ({ ...r, count: r.count }));
}
