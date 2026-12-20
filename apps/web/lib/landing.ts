import "server-only";
import { countJobs, LANDING_PAGES, MIN_JOBS_TO_INDEX } from "@samepath/search";
import { unstable_cache } from "next/cache";
import { createHash } from "node:crypto";
import { db } from "./db";

/**
 * Open-job counts for every landing page, cached for an hour (a few hundred milliseconds of
 * queries to rebuild). Decides which pages are indexed, linked and listed in the sitemap.
 */
// The data cache lives on disk and survives rebuilds; keying it by database keeps counts from one
// database (say, a local copy of production) from ever serving another.
const dbKey = createHash("sha256")
  .update(process.env.DATABASE_URL ?? "")
  .digest("hex")
  .slice(0, 12);

// Counted a few at a time: over 500 pages one by one kept a cold /browse waiting on the database,
// and all at once would take every pooled connection from the requests running alongside.
const COUNT_CONCURRENCY = 4;

export const landingCounts = unstable_cache(
  async (): Promise<Record<string, number>> => {
    const counts: Record<string, number> = {};
    let next = 0;
    const worker = async () => {
      while (next < LANDING_PAGES.length) {
        const page = LANDING_PAGES[next++]!;
        counts[page.slug] = await countJobs(db(), page.params);
      }
    };
    await Promise.all(Array.from({ length: COUNT_CONCURRENCY }, worker));
    return counts;
  },
  ["landing-counts", dbKey],
  { revalidate: 3600 },
);

export async function indexableLandingPages() {
  const counts = await landingCounts();
  return LANDING_PAGES.filter((p) => (counts[p.slug] ?? 0) >= MIN_JOBS_TO_INDEX).map((p) => ({
    ...p,
    count: counts[p.slug] ?? 0,
  }));
}
