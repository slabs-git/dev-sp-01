import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { companies, jobs, type Db } from "@samepath/db";
import { asc, eq, isNull } from "drizzle-orm";

/** Longest description kept per job, so the static prototype stays small enough to host. */
export const DESCRIPTION_LIMIT = 1500;
/** Descriptions are split into this many files by job id, and the page loads one at a time. */
export const DESCRIPTION_BUCKETS = 64;

const REMOTE = { remote: "r", hybrid: "h", onsite: "o", unknown: "u" } as const;
const VISA = { yes: "y", no: "n", unknown: "u" } as const;

function shorten(text: string): string {
  const clean = text.replace(/\n{3,}/g, "\n\n").trim();
  if (clean.length <= DESCRIPTION_LIMIT) return clean;
  const cut = clean.slice(0, DESCRIPTION_LIMIT);
  const end = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("\n"));
  return `${(end > DESCRIPTION_LIMIT * 0.6 ? cut.slice(0, end + 1) : cut).trim()}…`;
}

/**
 * Write the open jobs as a static data set for the browser-only prototype: `jobs.json` holds
 * the companies and one compact row per job, `desc/<id % 64>.json` the shortened descriptions.
 */
export async function exportPrototype(
  db: Db,
  outDir: string,
): Promise<{ jobs: number; companies: number }> {
  const rows = await db
    .select({ job: jobs, company: companies })
    .from(jobs)
    .innerJoin(companies, eq(jobs.companyId, companies.id))
    .where(isNull(jobs.closedAt))
    .orderBy(asc(companies.name), asc(jobs.title));

  const companyIndex = new Map<string, number>();
  const companyRows: [string, string, string, number][] = [];
  const jobRows: unknown[] = [];
  const buckets: Record<number, string>[] = Array.from({ length: DESCRIPTION_BUCKETS }, () => ({}));

  rows.forEach(({ job, company }, id) => {
    let c = companyIndex.get(company.id);
    if (c === undefined) {
      c = companyRows.length;
      companyIndex.set(company.id, c);
      companyRows.push([company.name, company.domain, company.atsType ?? "", 0]);
    }
    const companyRow = companyRows[c];
    if (companyRow) companyRow[3]++;
    const posted = job.postedAt ?? job.firstSeenAt;
    jobRows.push([
      id,
      job.title,
      c,
      job.location ?? "",
      REMOTE[job.remoteType],
      job.seniority,
      job.employmentType,
      VISA[job.visaSponsorship],
      posted.toISOString().slice(0, 10),
      job.salaryMin,
      job.salaryMax,
      job.salaryCurrency,
      job.salaryPeriod,
      job.applyUrl,
    ]);
    const bucket = buckets[id % DESCRIPTION_BUCKETS];
    if (bucket) bucket[id] = shorten(job.descriptionText);
  });

  await mkdir(join(outDir, "desc"), { recursive: true });
  await writeFile(
    join(outDir, "jobs.json"),
    JSON.stringify({ companies: companyRows, jobs: jobRows }),
  );
  await Promise.all(
    buckets.map((b, i) => writeFile(join(outDir, "desc", `${i}.json`), JSON.stringify(b))),
  );
  return { jobs: jobRows.length, companies: companyRows.length };
}
