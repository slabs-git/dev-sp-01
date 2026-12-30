import { applications, companies, hiddenCompanies, jobs, sources, type Db } from "@samepath/db";
import { and, desc, eq, isNull, sql, type SQL } from "drizzle-orm";
import { PAGE_SIZE, type SearchParams } from "./params.js";

/** Jobs first posted longer ago than this are hidden unless re-confirmed (ADR 0005, option 3). */
export const STALE_AFTER_DAYS = 120;

export type JobSummary = {
  id: string;
  title: string;
  companyName: string;
  companyDomain: string;
  /** Headcount band and funding stage, when known (see @samepath/core company.ts). */
  companySize: string | null;
  companyStage: string | null;
  location: string | null;
  remoteType: string;
  seniority: string;
  employmentType: string;
  /** "yes", "no" or "unknown". Left out by queries that don't show it. */
  visaSponsorship?: string;
  salaryMin: number | null;
  salaryMax: number | null;
  salaryCurrency: string | null;
  salaryPeriod: string | null;
  postedAt: Date | null;
};

export interface SearchResult {
  jobs: JobSummary[];
  total: number;
  page: number;
  pageCount: number;
  tookMs: number;
}

const ANNUAL_FACTOR = sql`case ${jobs.salaryPeriod} when 'hour' then 2080 when 'day' then 260 when 'week' then 52 when 'month' then 12 else 1 end`;

/** Timestamps go into raw SQL as ISO strings; the postgres driver doesn't serialize Date there. */
const at = (d: Date) => sql`${d.toISOString()}::timestamptz`;

/** Listed: not removed, and either imported or an approved direct post. */
const LISTED = sql`${jobs.hiddenAt} is null and (${jobs.reviewStatus} is null or ${jobs.reviewStatus} = 'approved')`;

/** One test per asked-for skill: does the job's text mention it? */
const skillTests = (skills: string[]) =>
  skills.map((s) => sql`(${jobs.searchVector} @@ phraseto_tsquery('english', ${s}))`);

const escapeLike = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`);

/** Conditions shared by search and counts: open, not stale, plus the user's filters. */
function conditions(p: SearchParams, now: Date): SQL[] {
  const staleCutoff = new Date(now.getTime() - STALE_AFTER_DAYS * 86_400_000);
  const where: SQL[] = [
    isNull(jobs.closedAt),
    LISTED,
    sql`(${jobs.postedAt} is null or ${jobs.postedAt} >= ${at(staleCutoff)})`,
  ];
  if (p.q && p.titleOnly) {
    // The indexed vector narrows the rows; the title-only vector then rechecks them.
    where.push(
      sql`(${jobs.searchVector} @@ websearch_to_tsquery('english', ${p.q}) and to_tsvector('english', ${jobs.title}) @@ websearch_to_tsquery('english', ${p.q}))`,
    );
  } else if (p.q) {
    where.push(
      sql`(${jobs.searchVector} @@ websearch_to_tsquery('english', ${p.q}) or ${jobs.normalizedTitle} % ${p.q.toLowerCase()})`,
    );
  }
  // Skills alone (no keyword): a job must mention at least one. With a keyword they only rank.
  if (p.skills?.length && !p.q) where.push(sql`(${sql.join(skillTests(p.skills), sql` or `)})`);
  if (p.l) {
    if (/^remote$/i.test(p.l)) where.push(eq(jobs.remoteType, "remote"));
    else where.push(sql`${jobs.location} ilike ${`%${escapeLike(p.l)}%`}`);
  }
  if (p.remote.length) where.push(sql`${jobs.remoteType} in ${p.remote}`);
  if (p.seniority.length) where.push(sql`${jobs.seniority} in ${p.seniority}`);
  if (p.category.length) where.push(sql`${jobs.category} in ${p.category}`);
  if (p.industry.length) where.push(sql`${companies.industry} in ${p.industry}`);
  if (p.hourly) where.push(eq(jobs.salaryPeriod, "hour"));
  if (p.since) where.push(sql`${jobs.firstSeenAt} > ${at(p.since)}`);
  if (p.paid) where.push(sql`${jobs.salaryMin} is not null`);
  if (p.visa) where.push(eq(jobs.visaSponsorship, "yes"));
  if (p.salary)
    where.push(
      sql`${jobs.salaryCurrency} = 'USD' and ${jobs.salaryMax} * ${ANNUAL_FACTOR} >= ${p.salary}`,
    );
  if (p.posted)
    where.push(
      sql`${jobs.postedAt} >= ${at(new Date(now.getTime() - Number(p.posted) * 86_400_000))}`,
    );
  if (p.company) where.push(eq(companies.domain, p.company.toLowerCase()));
  // Without a signed-in person there's nothing tracked to leave out.
  // A company asked for by name is shown even if it's hidden: the person asked for it.
  if (p.hiddenBy && !p.company)
    where.push(
      sql`not exists (select 1 from ${hiddenCompanies} where ${hiddenCompanies.userId} = ${p.hiddenBy} and ${hiddenCompanies.companyId} = ${jobs.companyId})`,
    );
  if (p.untracked && p.trackedBy)
    where.push(
      sql`not exists (select 1 from ${applications} where ${applications.userId} = ${p.trackedBy} and ${applications.jobId} = ${jobs.id})`,
    );
  return where;
}

/**
 * Search open jobs. One row per fingerprint (the same role from two sources, or listed twice on one
 * board, shows once). Relevance blends full-text rank with title trigram similarity.
 */
export async function searchJobs(db: Db, p: SearchParams, now = new Date()): Promise<SearchResult> {
  const started = performance.now();
  const page = p.page ?? 1;
  const skills = p.skills ?? [];
  const sort = p.sort ?? (p.q || skills.length ? "relevance" : "newest");
  const textRank = p.q
    ? sql`ts_rank_cd(${jobs.searchVector}, websearch_to_tsquery('english', ${p.q})) + similarity(${jobs.normalizedTitle}, ${p.q.toLowerCase()})`
    : sql`0`;
  // Share of the asked-for skills the job mentions, worth as much as a strong title match.
  const skillRank = skills.length
    ? sql`(${sql.join(
        skillTests(skills).map((t) => sql`(case when ${t} then 1 else 0 end)`),
        sql` + `,
      )})::real / ${skills.length}`
    : sql`0`;
  const rank = sql`${textRank} + ${skillRank}`;
  const where = and(...conditions(p, now));
  const order =
    sort === "relevance"
      ? sql`rank desc, posted_at desc nulls last, id`
      : sort === "salary"
        ? sql`annual_max desc nulls last, posted_at desc nulls last, id`
        : sql`posted_at desc nulls last, id`;

  // count(*) over () is a bigint, which the driver returns as a string.
  const rows = await db.execute<JobSummary & { total: string }>(sql`
    with base as (
      select distinct on (${jobs.fingerprint})
        ${jobs.id} as id, ${jobs.title} as title, ${companies.name} as "companyName", ${companies.domain} as "companyDomain",
        ${companies.sizeBand} as "companySize", ${companies.stage} as "companyStage",
        ${jobs.location} as location, ${jobs.remoteType} as "remoteType", ${jobs.seniority} as seniority,
        ${jobs.employmentType} as "employmentType", ${jobs.visaSponsorship} as "visaSponsorship", ${jobs.salaryMin} as "salaryMin", ${jobs.salaryMax} as "salaryMax",
        ${jobs.salaryCurrency} as "salaryCurrency", ${jobs.salaryPeriod} as "salaryPeriod", ${jobs.postedAt} as posted_at,
        ${rank} as rank, ${jobs.salaryMax} * ${ANNUAL_FACTOR} as annual_max
      from ${jobs} join ${companies} on ${companies.id} = ${jobs.companyId}
      where ${where}
      order by ${jobs.fingerprint}, ${jobs.postedAt} desc nulls last, ${jobs.id}
    )
    select id, title, "companyName", "companyDomain", "companySize", "companyStage", location, "remoteType", seniority, "employmentType", "visaSponsorship",
      "salaryMin", "salaryMax", "salaryCurrency", "salaryPeriod", posted_at as "postedAt", count(*) over () as total
    from base
    order by ${order}
    limit ${PAGE_SIZE} offset ${(page - 1) * PAGE_SIZE}
  `);

  const total = Number(rows[0]?.total ?? (page > 1 ? await countJobs(db, p, now) : 0));
  return {
    jobs: rows.map(({ total: _total, ...job }) => ({
      ...job,
      postedAt: job.postedAt ? new Date(job.postedAt) : null,
    })),
    total,
    page,
    pageCount: Math.max(1, Math.ceil(total / PAGE_SIZE)),
    tookMs: Math.round(performance.now() - started),
  };
}

/** Count matching jobs (used when a page past the end returns no rows to read the total from). */
export async function countJobs(db: Db, p: SearchParams, now = new Date()): Promise<number> {
  const [row] = await db.execute<{ n: number }>(sql`
    select count(distinct ${jobs.fingerprint})::int as n
    from ${jobs} join ${companies} on ${companies.id} = ${jobs.companyId}
    where ${and(...conditions(p, now))}
  `);
  return row?.n ?? 0;
}

/** How many days count as "new" for a saved search. */
export const NEW_JOB_DAYS = "7" as const;

/**
 * What a saved search finds today: all open matches, and those posted in the last week. `fresh`
 * is null when the search already limits itself to a week or less, where it would say the same.
 */
export async function savedSearchCounts(
  db: Db,
  p: SearchParams,
  now = new Date(),
): Promise<{ total: number; fresh: number | null }> {
  const narrow = p.posted !== undefined && Number(p.posted) <= Number(NEW_JOB_DAYS);
  const [total, fresh] = await Promise.all([
    countJobs(db, p, now),
    narrow ? null : countJobs(db, { ...p, posted: NEW_JOB_DAYS }, now),
  ]);
  return { total, fresh };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface JobDetail extends JobSummary {
  descriptionHtml: string;
  applyUrl: string;
  /** People apply on samepath, and land in the employer's pipeline. */
  applyOnSamepath: boolean;
  closedAt: Date | null;
  lastSeenAt: Date;
  salaryFromText: boolean;
  sourceKind: string;
  sourceName: string;
  companyId: string;
  companyLastRoundUsdM: number | null;
  companyLastRoundOn: string | null;
  companyVerified: boolean;
  /** Industry key, or null when the company's industry isn't known. */
  companyIndustry: string | null;
  category: string;
  reviewStatus: "pending" | "approved" | "rejected" | null;
  hiddenAt: Date | null;
  employerConfirmedAt: Date | null;
  /** Skill keys the employer marked as must-haves (direct posts only; empty otherwise). */
  mustHaveSkills: string[];
}

/** One job by id, open or closed (closed jobs render a notice and are not indexed). */
export async function getJob(db: Db, id: string): Promise<JobDetail | null> {
  if (!UUID.test(id)) return null;
  const [row] = await db
    .select({
      id: jobs.id,
      title: jobs.title,
      companyName: companies.name,
      companyDomain: companies.domain,
      companyId: companies.id,
      companySize: companies.sizeBand,
      companyStage: companies.stage,
      companyLastRoundUsdM: companies.lastRoundUsdM,
      companyLastRoundOn: companies.lastRoundOn,
      companyVerified: sql<boolean>`${companies.verifiedAt} is not null`,
      companyIndustry: companies.industry,
      category: jobs.category,
      location: jobs.location,
      remoteType: jobs.remoteType,
      seniority: jobs.seniority,
      employmentType: jobs.employmentType,
      visaSponsorship: jobs.visaSponsorship,
      salaryMin: jobs.salaryMin,
      salaryMax: jobs.salaryMax,
      salaryCurrency: jobs.salaryCurrency,
      salaryPeriod: jobs.salaryPeriod,
      salaryFromText: jobs.salaryFromText,
      postedAt: jobs.postedAt,
      descriptionHtml: jobs.descriptionHtml,
      applyUrl: jobs.applyUrl,
      applyOnSamepath: jobs.applyOnSamepath,
      closedAt: jobs.closedAt,
      lastSeenAt: jobs.lastSeenAt,
      sourceKind: sources.kind,
      sourceName: sources.name,
      reviewStatus: jobs.reviewStatus,
      hiddenAt: jobs.hiddenAt,
      employerConfirmedAt: jobs.employerConfirmedAt,
      mustHaveSkills: jobs.mustHaveSkills,
    })
    .from(jobs)
    .innerJoin(companies, eq(companies.id, jobs.companyId))
    .innerJoin(sources, eq(sources.id, jobs.sourceId))
    .where(eq(jobs.id, id));
  return row ?? null;
}

export interface CompanyDetail {
  id: string;
  name: string;
  domain: string;
  atsType: string | null;
  verified: boolean;
  openJobs: number;
  sizeBand: string | null;
  stage: string | null;
  lastRoundUsdM: number | null;
  lastRoundOn: string | null;
  profileSourceUrl: string | null;
  profileCheckedOn: string | null;
}

export async function getCompany(
  db: Db,
  domain: string,
  now = new Date(),
): Promise<CompanyDetail | null> {
  const staleCutoff = new Date(now.getTime() - STALE_AFTER_DAYS * 86_400_000);
  const [row] = await db
    .select({
      id: companies.id,
      name: companies.name,
      domain: companies.domain,
      atsType: companies.atsType,
      verified: sql<boolean>`${companies.verifiedAt} is not null`,
      sizeBand: companies.sizeBand,
      stage: companies.stage,
      lastRoundUsdM: companies.lastRoundUsdM,
      lastRoundOn: companies.lastRoundOn,
      profileSourceUrl: companies.profileSourceUrl,
      profileCheckedOn: companies.profileCheckedOn,
      openJobs: sql<number>`(select count(distinct j.fingerprint)::int from jobs j where j.company_id = "companies"."id" and j.closed_at is null and j.hidden_at is null and (j.review_status is null or j.review_status = 'approved') and (j.posted_at is null or j.posted_at >= ${at(staleCutoff)}))`,
    })
    .from(companies)
    .where(eq(companies.domain, domain.toLowerCase()));
  return row ?? null;
}

/** Companies with open jobs, most jobs first (the companies index and sitemap). */
export async function listCompanies(db: Db, limit = 200, now = new Date()) {
  const staleCutoff = new Date(now.getTime() - STALE_AFTER_DAYS * 86_400_000);
  const rows = await db
    .select({
      name: companies.name,
      domain: companies.domain,
      openJobs: sql<number>`count(distinct ${jobs.fingerprint})::int`,
    })
    .from(companies)
    .innerJoin(
      jobs,
      and(
        eq(jobs.companyId, companies.id),
        isNull(jobs.closedAt),
        LISTED,
        sql`(${jobs.postedAt} is null or ${jobs.postedAt} >= ${at(staleCutoff)})`,
      ),
    )
    .groupBy(companies.id)
    .orderBy(desc(sql`count(distinct ${jobs.fingerprint})`), companies.name)
    .limit(limit);
  return rows;
}

/** Headline numbers for the home page. */
export async function boardStats(db: Db, now = new Date()) {
  const staleCutoff = new Date(now.getTime() - STALE_AFTER_DAYS * 86_400_000);
  const [row] = await db.execute<{ jobs: number; companies: number; with_salary: number }>(sql`
    select count(distinct ${jobs.fingerprint})::int as jobs,
      count(distinct ${jobs.companyId})::int as companies,
      count(distinct ${jobs.fingerprint}) filter (where ${jobs.salaryMin} is not null)::int as with_salary
    from ${jobs}
    where ${jobs.closedAt} is null and ${LISTED} and (${jobs.postedAt} is null or ${jobs.postedAt} >= ${at(staleCutoff)})
  `);
  const total = row?.jobs ?? 0;
  return {
    jobs: total,
    companies: row?.companies ?? 0,
    salaryShare: total ? (row?.with_salary ?? 0) / total : 0,
  };
}

export interface SalaryStats {
  /** Jobs with a USD salary among the matches. */
  count: number;
  /** Median of each range's midpoint, annualized, in USD. */
  median: number | null;
  p25: number | null;
  p75: number | null;
}

/** Salary context for a set of matches (landing pages): quartiles of annualized USD midpoints. */
export async function salaryStats(db: Db, p: SearchParams, now = new Date()): Promise<SalaryStats> {
  const [row] = await db.execute<{
    count: number;
    median: number | null;
    p25: number | null;
    p75: number | null;
  }>(sql`
    with matches as (
      select distinct on (${jobs.fingerprint}) (${jobs.salaryMin} + ${jobs.salaryMax}) / 2.0 * ${ANNUAL_FACTOR} as mid
      from ${jobs} join ${companies} on ${companies.id} = ${jobs.companyId}
      where ${and(...conditions(p, now))} and ${jobs.salaryCurrency} = 'USD'
      order by ${jobs.fingerprint}
    )
    select count(*)::int as count,
      round(percentile_cont(0.5) within group (order by mid))::int as median,
      round(percentile_cont(0.25) within group (order by mid))::int as p25,
      round(percentile_cont(0.75) within group (order by mid))::int as p75
    from matches
  `);
  return {
    count: row?.count ?? 0,
    median: row?.median ?? null,
    p25: row?.p25 ?? null,
    p75: row?.p75 ?? null,
  };
}

/** The companies with the most matching jobs (landing page copy and internal links). */
export async function topCompanies(
  db: Db,
  p: SearchParams,
  limit = 5,
  now = new Date(),
): Promise<{ name: string; domain: string; jobs: number }[]> {
  const rows = await db.execute<{ name: string; domain: string; jobs: number }>(sql`
    select ${companies.name} as name, ${companies.domain} as domain, count(distinct ${jobs.fingerprint})::int as jobs
    from ${jobs} join ${companies} on ${companies.id} = ${jobs.companyId}
    where ${and(...conditions(p, now))}
    group by ${companies.id}
    order by jobs desc, name
    limit ${limit}
  `);
  return [...rows];
}

/** Open, non-stale jobs for the sitemap, most recently seen first. */
export async function jobsForSitemap(
  db: Db,
  limit = 45_000,
  now = new Date(),
): Promise<{ id: string; title: string; companyName: string; lastSeenAt: string }[]> {
  const staleCutoff = new Date(now.getTime() - STALE_AFTER_DAYS * 86_400_000);
  const rows = await db.execute<{
    id: string;
    title: string;
    companyName: string;
    lastSeenAt: string;
  }>(sql`
    select distinct on (${jobs.fingerprint}) ${jobs.id} as id, ${jobs.title} as title, ${companies.name} as "companyName",
      ${jobs.lastSeenAt} as "lastSeenAt"
    from ${jobs} join ${companies} on ${companies.id} = ${jobs.companyId}
    where ${jobs.closedAt} is null and ${LISTED} and (${jobs.postedAt} is null or ${jobs.postedAt} >= ${at(staleCutoff)})
    order by ${jobs.fingerprint}, ${jobs.postedAt} desc nulls last
    limit ${limit}
  `);
  return [...rows];
}

export interface SkillDemand {
  /** Open roles that mention the skill. */
  jobs: number;
  /** Of those, roles that also mention any of the paired terms (AI tools, for skill growth). */
  withPair: number;
}

/**
 * How many open roles mention each skill, and how many of those also mention any of `pair`.
 * Counts distinct roles (fingerprints), like search. One pass over the jobs that mention any skill.
 */
export async function skillDemand(
  db: Db,
  skills: string[],
  pair: string[],
  now = new Date(),
): Promise<Map<string, SkillDemand>> {
  const out = new Map<string, SkillDemand>();
  if (!skills.length) return out;
  const staleCutoff = new Date(now.getTime() - STALE_AFTER_DAYS * 86_400_000);
  const tests = skillTests(skills);
  const pairTest = pair.length ? sql`(${sql.join(skillTests(pair), sql` or `)})` : sql`false`;
  const columns = tests.map(
    (t, i) =>
      sql`count(distinct ${jobs.fingerprint}) filter (where ${t})::int as ${sql.raw(`s${String(i)}`)},
      count(distinct ${jobs.fingerprint}) filter (where ${t} and ${pairTest})::int as ${sql.raw(`p${String(i)}`)}`,
  );
  const [row] = await db.execute<Record<string, number>>(sql`
    select ${sql.join(columns, sql`, `)}
    from ${jobs}
    where ${jobs.closedAt} is null and ${LISTED}
      and (${jobs.postedAt} is null or ${jobs.postedAt} >= ${at(staleCutoff)})
      and (${sql.join(tests, sql` or `)})
  `);
  skills.forEach((s, i) =>
    out.set(s, { jobs: row?.[`s${String(i)}`] ?? 0, withPair: row?.[`p${String(i)}`] ?? 0 }),
  );
  return out;
}

export interface SearchFacets {
  remote: Record<string, number>;
  seniority: Record<string, number>;
  /** Jobs posted in the past 1, 7 and 30 days. */
  posted: Record<string, number>;
  /** Jobs whose annual USD range reaches each floor. */
  salary: Record<string, number>;
  paid: number;
  visa: number;
  category: Record<string, number>;
  industry: Record<string, number>;
  hourly: number;
}

/** Salary floors offered by the search filters, in annual USD. */
export const SALARY_FLOORS = [80, 100, 120, 150, 180, 200, 250].map((k) => k * 1000);

/**
 * Match counts for each filter option (the counts beside "Remote", "Senior", "$150K+"). Each
 * facet is counted with every other filter applied but its own left out, so picking one option
 * never zeroes its siblings.
 */
export async function searchFacets(
  db: Db,
  p: SearchParams,
  now = new Date(),
): Promise<SearchFacets> {
  const from = sql`from ${jobs} join ${companies} on ${companies.id} = ${jobs.companyId}`;
  const day = (n: number) => at(new Date(now.getTime() - n * 86_400_000));
  const grouped = async (
    col: SQL,
    without: Partial<SearchParams>,
  ): Promise<Record<string, number>> => {
    const rows = await db.execute<{ k: string | null; n: number }>(sql`
      select ${col} as k, count(distinct ${jobs.fingerprint})::int as n ${from}
      where ${and(...conditions({ ...p, ...without }, now))}
      group by 1
    `);
    const out: Record<string, number> = {};
    for (const r of rows) if (r.k !== null) out[r.k] = r.n; // a null key (unknown) isn't an option
    return out;
  };
  const counted = async (without: Partial<SearchParams>, filters: Record<string, SQL>) => {
    const cols = Object.entries(filters).map(
      ([k, f]) =>
        sql`count(distinct ${jobs.fingerprint}) filter (where ${f})::int as ${sql.identifier(k)}`,
    );
    const [row] = await db.execute<Record<string, number>>(sql`
      select ${sql.join(cols, sql`, `)} ${from}
      where ${and(...conditions({ ...p, ...without }, now))}
    `);
    return row ?? {};
  };
  const [remote, seniority, posted, salary, flags, visa, category, industry, hourly] =
    await Promise.all([
      grouped(sql`${jobs.remoteType}`, { remote: [] }),
      grouped(sql`${jobs.seniority}`, { seniority: [] }),
      counted(
        { posted: undefined },
        Object.fromEntries(
          ["1", "7", "30"].map((d) => [d, sql`${jobs.postedAt} >= ${day(Number(d))}`]),
        ),
      ),
      counted(
        { salary: undefined },
        Object.fromEntries(
          SALARY_FLOORS.map((f) => [
            String(f),
            sql`${jobs.salaryCurrency} = 'USD' and ${jobs.salaryMax} * ${ANNUAL_FACTOR} >= ${f}`,
          ]),
        ),
      ),
      counted({ paid: false }, { paid: sql`${jobs.salaryMin} is not null` }),
      counted({ visa: false }, { visa: sql`${jobs.visaSponsorship} = 'yes'` }),
      grouped(sql`${jobs.category}`, { category: [] }),
      grouped(sql`${companies.industry}`, { industry: [] }),
      counted({ hourly: false }, { hourly: sql`${jobs.salaryPeriod} = 'hour'` }),
    ]);
  return {
    remote,
    seniority,
    posted,
    salary,
    paid: flags.paid ?? 0,
    visa: visa.visa ?? 0,
    category,
    industry,
    hourly: hourly.hourly ?? 0,
  };
}

/**
 * Open roles like this one at other companies: titles that read alike (trigram similarity),
 * same level first, newest first.
 */
export async function similarJobs(
  db: Db,
  job: { id: string; title: string; seniority: string; companyDomain: string },
  limit = 4,
  now = new Date(),
): Promise<JobSummary[]> {
  const staleCutoff = new Date(now.getTime() - STALE_AFTER_DAYS * 86_400_000);
  const title = job.title.toLowerCase();
  const rows = await db.execute<JobSummary>(sql`
    with base as (
      select distinct on (${jobs.fingerprint})
        ${jobs.id} as id, ${jobs.title} as title, ${companies.name} as "companyName", ${companies.domain} as "companyDomain",
        ${companies.sizeBand} as "companySize", ${companies.stage} as "companyStage",
        ${jobs.location} as location, ${jobs.remoteType} as "remoteType", ${jobs.seniority} as seniority,
        ${jobs.employmentType} as "employmentType", ${jobs.visaSponsorship} as "visaSponsorship", ${jobs.salaryMin} as "salaryMin", ${jobs.salaryMax} as "salaryMax",
        ${jobs.salaryCurrency} as "salaryCurrency", ${jobs.salaryPeriod} as "salaryPeriod", ${jobs.postedAt} as "postedAt",
        similarity(${jobs.normalizedTitle}, ${title}) + (case when ${jobs.seniority} = ${job.seniority} then 0.2 else 0 end) as score
      from ${jobs} join ${companies} on ${companies.id} = ${jobs.companyId}
      where ${jobs.closedAt} is null and ${LISTED}
        and (${jobs.postedAt} is null or ${jobs.postedAt} >= ${at(staleCutoff)})
        and ${companies.domain} <> ${job.companyDomain}
        and ${jobs.normalizedTitle} % ${title}
      order by ${jobs.fingerprint}, ${jobs.postedAt} desc nulls last
    )
    select * from base order by score desc, "postedAt" desc nulls last, id limit ${limit}
  `);
  return rows.map(({ score: _score, ...j }: JobSummary & { score?: number }) => ({
    ...j,
    postedAt: j.postedAt ? new Date(j.postedAt) : null,
  }));
}

export type CompanyListing = {
  name: string;
  domain: string;
  verified: boolean;
  openJobs: number;
  /** Open roles that list a pay range. */
  withPay: number;
  remoteJobs: number;
  /** Roles first seen in the past 7 days. */
  newThisWeek: number;
  /** A few of the newest open titles. */
  titles: string[];
};

/** The companies directory: open-role stats per company, optionally filtered by name. */
export async function companyDirectory(
  db: Db,
  opts: { q?: string; sort?: "jobs" | "new" | "name"; limit?: number } = {},
  now = new Date(),
): Promise<CompanyListing[]> {
  const staleCutoff = new Date(now.getTime() - STALE_AFTER_DAYS * 86_400_000);
  const weekAgo = new Date(now.getTime() - 7 * 86_400_000);
  const q = opts.q?.trim().slice(0, 80) ?? "";
  const order =
    opts.sort === "new"
      ? sql`"newThisWeek" desc, "openJobs" desc, name`
      : opts.sort === "name"
        ? sql`lower(name)`
        : sql`"openJobs" desc, name`;
  const rows = await db.execute<CompanyListing>(sql`
    with open_jobs as (
      select distinct on (${jobs.fingerprint}) ${jobs.companyId} as company_id, ${jobs.title} as title,
        ${jobs.salaryMin} as salary_min, ${jobs.remoteType} as remote_type, ${jobs.firstSeenAt} as first_seen,
        ${jobs.postedAt} as posted_at
      from ${jobs}
      where ${jobs.closedAt} is null and ${LISTED}
        and (${jobs.postedAt} is null or ${jobs.postedAt} >= ${at(staleCutoff)})
      order by ${jobs.fingerprint}, ${jobs.postedAt} desc nulls last
    )
    select ${companies.name} as name, ${companies.domain} as domain,
      ${companies.verifiedAt} is not null as verified,
      count(*)::int as "openJobs",
      count(*) filter (where o.salary_min is not null)::int as "withPay",
      count(*) filter (where o.remote_type = 'remote')::int as "remoteJobs",
      count(*) filter (where o.first_seen >= ${at(weekAgo)})::int as "newThisWeek",
      (array_agg(o.title order by o.posted_at desc nulls last))[1:3] as titles
    from open_jobs o join ${companies} on ${companies.id} = o.company_id
    ${q ? sql`where ${companies.name} ilike ${`%${escapeLike(q)}%`} or ${companies.domain} ilike ${`%${escapeLike(q)}%`}` : sql``}
    group by ${companies.id}
    order by ${order}
    limit ${opts.limit ?? 200}
  `);
  return [...rows];
}

export interface CompanyPace {
  /** Open roles first seen in the last 30 days. */
  newIn30Days: number;
  /** Whole days the longest-open role has been up (posted date, else first seen); null with none. */
  longestOpenDays: number | null;
  /** Open roles whose title matches one at this company that closed in the last 90 days. */
  reopened: number;
}

/**
 * How fast a company is hiring, from its own listings: the same open roles the company page
 * counts (listed, not stale, one per fingerprint).
 */
export async function companyPace(
  db: Db,
  companyId: string,
  now = new Date(),
): Promise<CompanyPace> {
  const staleCutoff = new Date(now.getTime() - STALE_AFTER_DAYS * 86_400_000);
  const monthAgo = new Date(now.getTime() - 30 * 86_400_000);
  const quarterAgo = new Date(now.getTime() - 90 * 86_400_000);
  const [row] = await db.execute<{
    newIn30Days: number;
    longestOpenDays: number | null;
    reopened: number;
  }>(sql`
    with open_jobs as (
      select distinct on (${jobs.fingerprint}) ${jobs.id} as id, ${jobs.normalizedTitle} as title,
        ${jobs.firstSeenAt} as first_seen, coalesce(${jobs.postedAt}, ${jobs.firstSeenAt}) as since
      from ${jobs}
      where ${jobs.companyId} = ${companyId} and ${jobs.closedAt} is null and ${LISTED}
        and (${jobs.postedAt} is null or ${jobs.postedAt} >= ${at(staleCutoff)})
      order by ${jobs.fingerprint}, ${jobs.postedAt} desc nulls last
    )
    select
      count(*) filter (where o.first_seen >= ${at(monthAgo)})::int as "newIn30Days",
      floor(extract(epoch from ${at(now)} - min(o.since)) / 86400)::int as "longestOpenDays",
      count(*) filter (where exists (
        select 1 from ${jobs} p
        where p.company_id = ${companyId} and p.normalized_title = o.title and p.id <> o.id
          and p.closed_at is not null and p.closed_at >= ${at(quarterAgo)}
      ))::int as reopened
    from open_jobs o
  `);
  return {
    newIn30Days: row?.newIn30Days ?? 0,
    longestOpenDays: row?.longestOpenDays ?? null,
    reopened: row?.reopened ?? 0,
  };
}

/**
 * When a role with the same title at the same company last closed, if that was in the last
 * 90 days: the role is open again. Null otherwise, and for a role that is itself closed.
 */
export async function reopenedAfter(db: Db, jobId: string, now = new Date()): Promise<Date | null> {
  if (!UUID.test(jobId)) return null;
  const quarterAgo = new Date(now.getTime() - 90 * 86_400_000);
  const [row] = await db.execute<{ closed: string | null }>(sql`
    select max(p.closed_at)::text as closed
    from ${jobs} j
    join ${jobs} p on p.company_id = j.company_id and p.normalized_title = j.normalized_title
    where j.id = ${jobId} and j.closed_at is null and p.id <> j.id
      and p.closed_at is not null and p.closed_at >= ${at(quarterAgo)} and p.closed_at <= ${at(now)}
  `);
  return row?.closed ? new Date(row.closed) : null;
}

export type SimilarCompany = {
  name: string;
  domain: string;
  /** Open roles there that ask for at least one of the skills. */
  matching: number;
  /** Which of the skills they ask for, in the order given. */
  shared: string[];
};

/**
 * Other companies hiring for the same skills as this one: the ones whose open roles ask for the
 * most of `skills` (this company's most-asked-for skills), then the most matching roles. A company
 * must share at least `minShared` skills to count, so one common word doesn't make a match.
 */
export async function similarCompanies(
  db: Db,
  p: { companyId: string; skills: string[]; hiddenBy?: string; limit?: number; minShared?: number },
  now = new Date(),
): Promise<SimilarCompany[]> {
  const skills = p.skills.slice(0, 6);
  const minShared = Math.min(p.minShared ?? 2, skills.length);
  if (!skills.length) return [];
  const staleCutoff = new Date(now.getTime() - STALE_AFTER_DAYS * 86_400_000);
  const tests = skillTests(skills);
  const columns = tests.map((t, i) => sql`bool_or(${t}) as ${sql.raw(`s${String(i)}`)}`);
  const hidden = p.hiddenBy
    ? sql` and not exists (select 1 from ${hiddenCompanies} where ${hiddenCompanies.userId} = ${p.hiddenBy} and ${hiddenCompanies.companyId} = ${companies.id})`
    : sql``;
  const rows = await db.execute<
    Record<string, unknown> & { name: string; domain: string; matching: number }
  >(sql`
    select ${companies.name} as name, ${companies.domain} as domain,
      count(distinct ${jobs.fingerprint})::int as matching, ${sql.join(columns, sql`, `)}
    from ${jobs} join ${companies} on ${companies.id} = ${jobs.companyId}
    where ${jobs.closedAt} is null and ${LISTED}
      and (${jobs.postedAt} is null or ${jobs.postedAt} >= ${at(staleCutoff)})
      and ${companies.id} <> ${p.companyId}${hidden}
      and (${sql.join(tests, sql` or `)})
    group by ${companies.id}
  `);
  return rows
    .map((r) => ({
      name: r.name,
      domain: r.domain,
      matching: r.matching,
      shared: skills.filter((_, i) => r[`s${String(i)}`] === true),
    }))
    .filter((c) => c.shared.length >= minShared)
    .sort(
      (a, b) =>
        b.shared.length - a.shared.length ||
        b.matching - a.matching ||
        a.name.localeCompare(b.name),
    )
    .slice(0, p.limit ?? 4);
}
