import {
  detectCategory,
  detectVisaSponsorship,
  htmlToText,
  jobFingerprint,
  type CompanySeed,
  type JobCategory,
  type NormalizedJob,
} from "@samepath/core";
import { companies, jobs, sources, type Db } from "@samepath/db";
import { adapters, type Http, type SourceAdapter } from "@samepath/ingest";
import { and, eq, inArray, isNull, lt, sql } from "drizzle-orm";
import type { RawStore } from "./raw-store.js";

/** A job not seen in its source for this long is closed (quality bar: closed within 24 h). */
export const CLOSE_AFTER_HOURS = 24;
/** Consecutive failures before a source is marked failing instead of degraded. */
export const FAILING_AFTER = 3;

export interface SourceRunResult {
  source: string;
  status: "ok" | "not_found" | "error";
  fetched: number;
  upserted: number;
  normalizeErrors: number;
  closed: number;
  error?: string;
}

type SourceRow = typeof sources.$inferSelect;
type CompanyRow = typeof companies.$inferSelect;

function toRow(
  job: NormalizedJob,
  company: CompanySeed,
  companyId: string,
  sourceId: string,
  now: Date,
) {
  const descriptionText = htmlToText(job.descriptionHtml);
  return {
    companyId,
    sourceId,
    externalId: job.externalId,
    title: job.title,
    normalizedTitle: job.normalizedTitle,
    descriptionHtml: job.descriptionHtml,
    descriptionText,
    location: job.location,
    remoteType: job.remoteType,
    salaryMin: job.salary ? Math.round(job.salary.min) : null,
    salaryMax: job.salary ? Math.round(job.salary.max) : null,
    salaryCurrency: job.salary?.currency ?? null,
    salaryPeriod: job.salary?.period ?? null,
    salaryFromText: job.salary?.origin === "text",
    seniority: job.seniority,
    employmentType: job.employmentType,
    visaSponsorship: detectVisaSponsorship(descriptionText),
    category: detectCategory(job.title),
    applyUrl: job.applyUrl,
    postedAt: job.postedAt,
    firstSeenAt: now,
    lastSeenAt: now,
    closedAt: null,
    fingerprint: jobFingerprint(company.domain, job.title, job.location),
  };
}

/**
 * One ingestion pass for one ATS source: fetch, store the raw payload, normalize, upsert on
 * (source_id, external_id), close jobs not seen for 24 h, and record the source's health.
 */
export async function runSource(
  db: Db,
  source: SourceRow,
  company: CompanyRow,
  deps: { http: Http; rawStore: RawStore; now?: Date; adapter?: SourceAdapter },
): Promise<SourceRunResult> {
  const now = deps.now ?? new Date();
  const result: SourceRunResult = {
    source: source.name,
    status: "ok",
    fetched: 0,
    upserted: 0,
    normalizeErrors: 0,
    closed: 0,
  };
  const ats = company.atsType;
  const adapter = deps.adapter ?? (ats ? adapters[ats] : undefined);
  if (!ats || !company.atsSlug || !adapter) {
    return { ...result, status: "error", error: `no adapter for ${source.name}` };
  }
  const seed: CompanySeed = {
    name: company.name,
    domain: company.domain,
    ats,
    slug: company.atsSlug,
  };

  let raw: unknown[] | null;
  try {
    raw = await adapter.fetch(seed, deps.http);
  } catch (err) {
    const errorCount = source.errorCount + 1;
    await db
      .update(sources)
      .set({
        lastRunAt: now,
        errorCount,
        status: errorCount >= FAILING_AFTER ? "failing" : "degraded",
      })
      .where(eq(sources.id, source.id));
    return { ...result, status: "error", error: err instanceof Error ? err.message : String(err) };
  }

  if (raw === null) {
    // The board is gone: the company left this ATS or renamed its slug. A single 404 can be a
    // blip on the ATS side, so jobs are only closed once it has been missing FAILING_AFTER runs
    // in a row (closing them sends "saved job closed" notifications that can't be taken back).
    const errorCount = source.errorCount + 1;
    const gone = errorCount >= FAILING_AFTER;
    const closed = gone ? await closeStale(db, source.id, now, 0) : 0;
    await db
      .update(sources)
      .set({ lastRunAt: now, status: gone ? "failing" : "degraded", errorCount })
      .where(eq(sources.id, source.id));
    return { ...result, status: "not_found", closed };
  }

  result.fetched = raw.length;
  await deps.rawStore.put(source.name, now, raw);

  const rows = [];
  const seen = new Set<string>();
  for (const r of raw) {
    try {
      const row = toRow(adapter.normalize(r, seed), seed, company.id, source.id, now);
      if (seen.has(row.externalId)) continue; // a feed listing the same id twice
      seen.add(row.externalId);
      rows.push(row);
    } catch {
      result.normalizeErrors++;
    }
  }

  for (let i = 0; i < rows.length; i += 200) {
    const batch = rows.slice(i, i + 200);
    await db
      .insert(jobs)
      .values(batch)
      .onConflictDoUpdate({
        target: [jobs.sourceId, jobs.externalId],
        set: {
          title: sql`excluded.title`,
          normalizedTitle: sql`excluded.normalized_title`,
          descriptionHtml: sql`excluded.description_html`,
          descriptionText: sql`excluded.description_text`,
          location: sql`excluded.location`,
          remoteType: sql`excluded.remote_type`,
          salaryMin: sql`excluded.salary_min`,
          salaryMax: sql`excluded.salary_max`,
          salaryCurrency: sql`excluded.salary_currency`,
          salaryPeriod: sql`excluded.salary_period`,
          salaryFromText: sql`excluded.salary_from_text`,
          seniority: sql`excluded.seniority`,
          employmentType: sql`excluded.employment_type`,
          visaSponsorship: sql`excluded.visa_sponsorship`,
          category: sql`excluded.category`,
          applyUrl: sql`excluded.apply_url`,
          postedAt: sql`excluded.posted_at`,
          fingerprint: sql`excluded.fingerprint`,
          lastSeenAt: sql`excluded.last_seen_at`,
          closedAt: sql`null`, // a job that reappears is open again
        },
      });
    result.upserted += batch.length;
  }

  result.closed = await closeStale(db, source.id, now, CLOSE_AFTER_HOURS);
  await db
    .update(sources)
    .set({ lastRunAt: now, status: "active", errorCount: 0 })
    .where(eq(sources.id, source.id));
  return result;
}

/** Close open jobs from a source whose last sighting is older than `hours`. */
async function closeStale(db: Db, sourceId: string, now: Date, hours: number): Promise<number> {
  const cutoff = new Date(now.getTime() - hours * 3_600_000);
  const closed = await db
    .update(jobs)
    .set({ closedAt: now })
    .where(
      and(
        eq(jobs.sourceId, sourceId),
        isNull(jobs.closedAt),
        hours === 0 ? sql`true` : lt(jobs.lastSeenAt, cutoff),
      ),
    )
    .returning({ id: jobs.id });
  return closed.length;
}

/** Run every ATS source (optionally a subset by name) with bounded concurrency. */
export async function runAllSources(
  db: Db,
  deps: { http: Http; rawStore: RawStore; now?: Date; concurrency?: number; only?: string[] },
): Promise<SourceRunResult[]> {
  const rows = await db
    .select({ source: sources, company: companies })
    .from(sources)
    .innerJoin(companies, eq(sources.companyId, companies.id))
    .where(
      and(
        eq(sources.kind, "ats"),
        deps.only?.length ? inArray(sources.name, deps.only) : sql`true`,
      ),
    );
  const queue = rows.filter((r) => r.source.status !== "disabled");
  const results: SourceRunResult[] = [];
  const workers = Array.from(
    { length: Math.min(deps.concurrency ?? 6, queue.length) },
    async () => {
      for (let next = queue.shift(); next; next = queue.shift()) {
        // One source's database or storage error mustn't fail the whole run.
        try {
          results.push(await runSource(db, next.source, next.company, deps));
        } catch (err) {
          results.push({
            source: next.source.name,
            status: "error",
            fetched: 0,
            upserted: 0,
            normalizeErrors: 0,
            closed: 0,
            error: err instanceof Error ? err.message : String(err),
          });
        }
      }
    },
  );
  await Promise.all(workers);
  return results.sort((a, b) => a.source.localeCompare(b.source));
}

/**
 * Set every job's category from its title again: after the category rules change, or once after
 * the migration that added the column (ingested jobs get theirs on the next run anyway, but
 * jobs employers posted here are never re-ingested). Returns the number of jobs that changed.
 */
export async function recategorizeJobs(db: Db): Promise<number> {
  const rows = await db
    .select({ id: jobs.id, title: jobs.title, category: jobs.category })
    .from(jobs);
  const changed = new Map<JobCategory, string[]>();
  for (const r of rows) {
    const category = detectCategory(r.title);
    if (category !== r.category) changed.set(category, [...(changed.get(category) ?? []), r.id]);
  }
  let n = 0;
  for (const [category, ids] of changed) {
    for (let i = 0; i < ids.length; i += 1000) {
      const batch = ids.slice(i, i + 1000);
      await db.update(jobs).set({ category }).where(inArray(jobs.id, batch));
      n += batch.length;
    }
  }
  return n;
}
