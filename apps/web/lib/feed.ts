import "server-only";
import { getProfile, skillKey, skillLabel, skillsInText } from "@samepath/members";
import {
  companyMoments,
  jobSummariesByIds,
  parseSearchParams,
  recentJobsWithText,
  searchJobs,
  trendingJobs,
  type CompanyMoment,
  type JobSummary,
} from "@samepath/search";
import { db } from "./db";

export const FEED_TABS = ["for-you", "latest", "trending"] as const;
export type FeedTab = (typeof FEED_TABS)[number];
const PER_PAGE = 20;

export type FeedEntry =
  | { kind: "job"; job: JobSummary; reason?: string; tag?: "match" | "trending" | "new" }
  | { kind: "company"; moment: CompanyMoment };

export interface Feed {
  tab: FeedTab;
  entries: FeedEntry[];
  page: number;
  hasMore: boolean;
  /** For you needs skills on the profile; false shows a prompt instead. */
  hasSkills: boolean;
}

const listOf = (xs: string[]) =>
  xs.length <= 1 ? (xs[0] ?? "") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1] ?? ""}`;

async function forYou(userId: string, page: number, now: Date) {
  const profile = await getProfile(db(), userId);
  const mine = new Set(profile.blocks.flatMap((b) => b.skills).map(skillKey));
  if (!mine.size) return { entries: [] as FeedEntry[], hasMore: false, hasSkills: false };
  const scored = (await recentJobsWithText(db(), { now, hiddenBy: userId }))
    .map((j) => {
      const wanted = skillsInText(j.text);
      const hit = wanted.filter((s) => mine.has(s));
      return { ...j, hit, share: wanted.length ? hit.length / wanted.length : 0 };
    })
    .filter((j) => j.hit.length > 0)
    .sort(
      (a, b) =>
        Number(b.hit.length >= 2 && b.share >= 0.5) - Number(a.hit.length >= 2 && a.share >= 0.5) ||
        b.hit.length - a.hit.length ||
        b.firstSeenAt.getTime() - a.firstSeenAt.getTime(),
    );
  const slice = scored.slice((page - 1) * PER_PAGE, page * PER_PAGE);
  const hits = new Map(slice.map((s) => [s.id, s.hit]));
  const jobs = await jobSummariesByIds(
    db(),
    slice.map((s) => s.id),
  );
  return {
    entries: jobs.map((job): FeedEntry => ({
      kind: "job",
      job,
      tag: "match",
      reason: `Matches your ${listOf((hits.get(job.id) ?? []).slice(0, 3).map(skillLabel))}`,
    })),
    hasMore: scored.length > page * PER_PAGE,
    hasSkills: true,
  };
}

async function latest(page: number, now: Date, hiddenBy?: string) {
  const result = await searchJobs(
    db(),
    { ...parseSearchParams({}), sort: "newest", page, ...(hiddenBy ? { hiddenBy } : {}) },
    now,
  );
  return {
    entries: result.jobs.map((job): FeedEntry => {
      const fresh = job.postedAt && now.getTime() - job.postedAt.getTime() < 86_400_000;
      return fresh
        ? { kind: "job", job, tag: "new", reason: "Posted today" }
        : { kind: "job", job };
    }),
    hasMore: result.page < result.pageCount,
  };
}

async function trending(page: number, now: Date, hiddenBy?: string) {
  const rows = await trendingJobs(db(), {
    now,
    hiddenBy,
    limit: PER_PAGE + 1,
    offset: (page - 1) * PER_PAGE,
  });
  return {
    entries: rows.slice(0, PER_PAGE).map(({ job, saves }): FeedEntry => ({
      kind: "job",
      job,
      tag: "trending",
      reason: saves
        ? `Saved by ${String(saves)} ${saves === 1 ? "person" : "people"} this week`
        : "Getting attention this week",
    })),
    hasMore: rows.length > PER_PAGE,
  };
}

/** The home feed for one tab and page, with "company is hiring" moments woven into page one. */
export async function homeFeed({
  tab,
  userId,
  page = 1,
  now = new Date(),
}: {
  tab: FeedTab;
  userId?: string | undefined;
  page?: number;
  now?: Date;
}): Promise<Feed> {
  const base =
    tab === "for-you" && userId
      ? await forYou(userId, page, now)
      : tab === "trending"
        ? { ...(await trending(page, now, userId)), hasSkills: true }
        : { ...(await latest(page, now, userId)), hasSkills: true };
  const entries = [...base.entries];
  if (page === 1 && entries.length >= 4) {
    const moments = await companyMoments(db(), { now, limit: 2, hiddenBy: userId });
    moments.forEach((m, i) => entries.splice(4 + i * 7, 0, { kind: "company", moment: m }));
  }
  return {
    tab: tab === "for-you" && !userId ? "latest" : tab,
    entries,
    page,
    hasMore: base.hasMore,
    hasSkills: base.hasSkills,
  };
}
