/**
 * The employer control panel: what a recruiter or hiring manager needs per job (reach, conversion,
 * pay against the market, listing health) and the open-to-work candidates who match it.
 *
 * Candidate privacy: only people who turned on "open to work" are ever considered. Employers see a
 * name as the person shows it (their card name, or first name and initial), their blocks, skills
 * and verification, never their email, salary floor or photo. Someone whose salary floor is above
 * the job's pay is quietly left out, so neither side wastes time and the floor stays private.
 */
import {
  blockSkills,
  companies,
  sources,
  events,
  jobInvites,
  jobs,
  profileBlocks,
  profiles,
  skills,
  users,
  type Db,
} from "@samepath/db";
import { cardSummary, getProfile, skillKey, skillsInText, type Rarity } from "@samepath/members";
import { and, eq, gte, inArray, isNull, or, sql } from "drizzle-orm";

const DAY = 86_400_000;
const UUID = /^[0-9a-f-]{36}$/i;

/** Pay periods to a year, for comparing listings. */
export const ANNUAL: Record<string, number> = {
  year: 1,
  month: 12,
  week: 52,
  day: 260,
  hour: 2080,
};
const annual = (amount: number | null, period: string | null) =>
  amount !== null && period && ANNUAL[period] ? amount * ANNUAL[period] : null;

// --- Per-job insights -------------------------------------------------------------------------

export interface ChecklistItem {
  id: string;
  label: string;
  done: boolean;
  /** What to do about it, when not done. */
  hint: string;
}

export interface JobInsights {
  id: string;
  title: string;
  location: string | null;
  remoteType: string;
  status: "live" | "in_review" | "rejected" | "closed" | "removed";
  source: "imported" | "direct";
  /** Daily views for the last 14 days, oldest first. */
  daily: number[];
  views: number;
  applyClicks: number;
  saves: number;
  /** Apply clicks per view over 30 days, 0–1; null with no views. */
  applyRate: number | null;
  /** The same rate across all of samepath, for context. */
  siteApplyRate: number | null;
  invites: number;
  daysLive: number | null;
  pay: { deltaPct: number; comparables: number; median: number } | null;
  skills: string[];
  checklist: ChecklistItem[];
}

async function ownJob(db: Db, companyId: string, jobId: string) {
  if (!UUID.test(jobId) || !UUID.test(companyId)) return undefined;
  const [row] = await db
    .select()
    .from(jobs)
    .where(and(eq(jobs.id, jobId), eq(jobs.companyId, companyId)));
  return row;
}

function statusOf(j: {
  hiddenAt: Date | null;
  reviewStatus: string | null;
  closedAt: Date | null;
}): JobInsights["status"] {
  if (j.hiddenAt) return "removed";
  if (j.reviewStatus === "pending") return "in_review";
  if (j.reviewStatus === "rejected") return "rejected";
  if (j.closedAt) return "closed";
  return "live";
}

/** Views per day for the last `days` days, oldest first, for each job given. */
export async function dailyViews(
  db: Db,
  jobIds: string[],
  now = new Date(),
  days = 14,
): Promise<Map<string, number[]>> {
  const out = new Map(jobIds.map((id) => [id, Array.from({ length: days }, () => 0)]));
  if (!jobIds.length) return out;
  const start = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()) - (days - 1) * DAY,
  );
  const rows = await db
    .select({
      jobId: events.jobId,
      day: sql<string>`to_char(${events.at} at time zone 'UTC', 'YYYY-MM-DD')`,
      n: sql<number>`count(*)::int`,
    })
    .from(events)
    .where(and(inArray(events.jobId, jobIds), eq(events.type, "view"), gte(events.at, start)))
    .groupBy(events.jobId, sql`2`);
  for (const r of rows) {
    const series = r.jobId ? out.get(r.jobId) : undefined;
    const i = Math.round((Date.parse(`${r.day}T00:00:00Z`) - start.getTime()) / DAY);
    if (series && i >= 0 && i < days) series[i] = (series[i] ?? 0) + r.n;
  }
  return out;
}

/** Apply clicks per view across the whole site in the last 30 days. */
export async function siteApplyRate(db: Db, now = new Date()): Promise<number | null> {
  const since = new Date(now.getTime() - 30 * DAY);
  const [row] = await db
    .select({
      views: sql<number>`count(*) filter (where ${events.type} = 'view')::int`,
      clicks: sql<number>`count(*) filter (where ${events.type} = 'apply_click')::int`,
    })
    .from(events)
    .where(gte(events.at, since));
  return row && row.views > 0 ? row.clicks / row.views : null;
}

/** This job's pay midpoint against open listings with the same normalized title (needs 5+). */
export async function payVsMarket(
  db: Db,
  job: {
    id: string;
    normalizedTitle: string;
    salaryMin: number | null;
    salaryMax: number | null;
    salaryPeriod: string | null;
    salaryCurrency: string | null;
  },
) {
  const lo = annual(job.salaryMin, job.salaryPeriod);
  const hi = annual(job.salaryMax, job.salaryPeriod);
  if (lo === null || hi === null || job.salaryCurrency !== "USD") return null;
  const mid = (lo + hi) / 2;
  const rows = await db
    .select({ min: jobs.salaryMin, max: jobs.salaryMax, period: jobs.salaryPeriod })
    .from(jobs)
    .where(
      and(
        eq(jobs.normalizedTitle, job.normalizedTitle),
        isNull(jobs.closedAt),
        isNull(jobs.hiddenAt),
        eq(jobs.salaryCurrency, "USD"),
        sql`${jobs.id} <> ${job.id}`,
      ),
    );
  const mids = rows
    .map((r) => {
      const a = annual(r.min, r.period);
      const b = annual(r.max, r.period);
      return a !== null && b !== null ? (a + b) / 2 : null;
    })
    .filter((x): x is number => x !== null)
    .sort((a, b) => a - b);
  if (mids.length < 5) return null;
  const half = Math.floor(mids.length / 2);
  const m = mids.length % 2 ? (mids[half] ?? 0) : ((mids[half - 1] ?? 0) + (mids[half] ?? 0)) / 2;
  return {
    deltaPct: Math.round(((mid - m) / m) * 100),
    comparables: mids.length,
    median: Math.round(m),
  };
}

export async function jobInsights(
  db: Db,
  companyId: string,
  jobId: string,
  now = new Date(),
): Promise<JobInsights | null> {
  const job = await ownJob(db, companyId, jobId);
  if (!job) return null;
  const since = new Date(now.getTime() - 30 * DAY);
  const [counts] = await db
    .select({
      views: sql<number>`count(*) filter (where ${events.type} = 'view')::int`,
      clicks: sql<number>`count(*) filter (where ${events.type} = 'apply_click')::int`,
      saves: sql<number>`count(*) filter (where ${events.type} = 'save')::int`,
    })
    .from(events)
    .where(and(eq(events.jobId, jobId), gte(events.at, since)));
  const [inv] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(jobInvites)
    .where(eq(jobInvites.jobId, jobId));
  const [source] = await db
    .select({ kind: sources.kind })
    .from(sources)
    .where(eq(sources.id, job.sourceId));
  const views = counts?.views ?? 0;
  const clicks = counts?.clicks ?? 0;
  const found = skillsInText(`${job.title}\n${job.descriptionText}`);
  const started = job.postedAt ?? job.firstSeenAt;
  const isDirect = source?.kind === "direct";
  return {
    id: job.id,
    title: job.title,
    location: job.location,
    remoteType: job.remoteType,
    status: statusOf(job),
    source: isDirect ? "direct" : "imported",
    daily: (await dailyViews(db, [jobId], now)).get(jobId) ?? [],
    views,
    applyClicks: clicks,
    saves: counts?.saves ?? 0,
    applyRate: views > 0 ? clicks / views : null,
    siteApplyRate: await siteApplyRate(db, now),
    invites: inv?.n ?? 0,
    daysLive:
      job.closedAt || !job.postedAt
        ? null
        : Math.max(0, Math.floor((now.getTime() - started.getTime()) / DAY)),
    pay: await payVsMarket(db, job),
    skills: found,
    checklist: [
      {
        id: "pay",
        label: "Pay range listed",
        done: job.salaryMin !== null,
        hint: "Listings with pay get far more applies. Add a range in your hiring system.",
      },
      {
        id: "skills",
        label: "Skills named in the description",
        done: found.length >= 3,
        hint: "Name the tools and skills the role uses; matching reads them.",
      },
      {
        id: "detail",
        label: "A full description",
        done: job.descriptionText.length >= 800,
        hint: "Say what the first months look like and who the team is.",
      },
      {
        id: "confirmed",
        label: isDirect ? "Posted directly" : "Confirmed by you",
        done: isDirect || !!job.employerConfirmedAt,
        hint: "Confirm the listing to show the verified employer badge.",
      },
    ],
  };
}

// --- Matching open-to-work candidates ---------------------------------------------------------

interface PoolEntry {
  skills: Set<string>;
  salaryFloor: number | null;
  /** When they last updated their profile: recruiters favour people who are active. */
  activeAt: Date;
}

/** Everyone open to work, with their skills (comparable keys) and private salary floor. */
async function candidatePool(db: Db): Promise<Map<string, PoolEntry>> {
  const rows = await db
    .select({
      userId: profiles.userId,
      salaryFloor: profiles.salaryFloor,
      activeAt: profiles.updatedAt,
      skill: skills.canonicalName,
    })
    .from(profiles)
    .innerJoin(users, eq(users.id, profiles.userId))
    .innerJoin(profileBlocks, eq(profileBlocks.profileId, profiles.userId))
    .innerJoin(blockSkills, eq(blockSkills.blockId, profileBlocks.id))
    .innerJoin(skills, eq(skills.id, blockSkills.skillId))
    .where(and(eq(profiles.visibleToRecruiters, true), isNull(users.deletedAt)));
  const pool = new Map<string, PoolEntry>();
  for (const r of rows) {
    const entry = pool.get(r.userId) ?? {
      skills: new Set<string>(),
      salaryFloor: r.salaryFloor,
      activeAt: r.activeAt,
    };
    entry.skills.add(skillKey(r.skill));
    pool.set(r.userId, entry);
  }
  return pool;
}

const payFits = (entry: PoolEntry, jobMaxAnnual: number | null) =>
  entry.salaryFloor === null || jobMaxAnnual === null || entry.salaryFloor <= jobMaxAnnual;

/** A match counts as strong at half the listing's skills or more. */
export const STRONG_MATCH = 50;

export interface CandidateMatch {
  userId: string;
  name: string;
  initials: string;
  headline: string;
  /** Their public card, if they have one. */
  handle: string | null;
  tier: Rarity;
  strength: number;
  verified: number;
  /** Share of the listing's skills they have, 0–100. */
  score: number;
  matched: string[];
  missing: string[];
  workPref: "remote" | "hybrid" | "onsite" | "unknown";
  locations: string[];
  recent: { title: string; org: string | null; type: string }[];
  invited: boolean;
  /** Last profile update. */
  activeAt: Date;
  /** They replied "not interested" to your invite. */
  declined: boolean;
}

const shownName = (displayName: string | null, isPublic: boolean, accountName: string | null) => {
  if (isPublic && displayName) return displayName;
  const parts = (accountName ?? "").trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "Open-to-work member";
  const [first = "", last = ""] = [parts[0], parts.length > 1 ? parts[parts.length - 1] : ""];
  return last ? `${first} ${last.charAt(0).toUpperCase()}.` : first;
};

/** Open-to-work candidates for one of the company's jobs, best first. */
export async function matchCandidates(
  db: Db,
  companyId: string,
  jobId: string,
  { limit = 12 } = {},
): Promise<{ jobSkills: string[]; candidates: CandidateMatch[] } | null> {
  const job = await ownJob(db, companyId, jobId);
  if (!job) return null;
  const jobSkills = skillsInText(`${job.title}\n${job.descriptionText}`);
  // Only live listings see candidates: otherwise unreviewed posts with varied pay ranges could be
  // used to work out people's private salary floors.
  if (!jobSkills.length || statusOf(job) !== "live") return { jobSkills, candidates: [] };
  const maxAnnual = annual(job.salaryMax, job.salaryPeriod);
  const pool = await candidatePool(db);
  const shortlist = [...pool.entries()]
    .filter(([, e]) => payFits(e, maxAnnual))
    .map(([userId, e]) => ({
      userId,
      activeAt: e.activeAt,
      matched: jobSkills.filter((s) => e.skills.has(s)),
    }))
    .filter((c) => c.matched.length > 0)
    .sort(
      (a, b) => b.matched.length - a.matched.length || b.activeAt.getTime() - a.activeAt.getTime(),
    )
    .slice(0, Math.max(limit * 3, 30));
  if (!shortlist.length) return { jobSkills, candidates: [] };

  const invited = new Map(
    (
      await db
        .select({ userId: jobInvites.userId, response: jobInvites.response })
        .from(jobInvites)
        .where(eq(jobInvites.jobId, jobId))
    ).map((r) => [r.userId, r.response]),
  );
  const people = await db
    .select({
      userId: users.id,
      accountName: users.name,
      displayName: profiles.displayName,
      handle: profiles.handle,
      isPublic: profiles.isPublic,
    })
    .from(users)
    .innerJoin(profiles, eq(profiles.userId, users.id))
    .where(
      inArray(
        users.id,
        shortlist.map((c) => c.userId),
      ),
    );
  const byId = new Map(people.map((p) => [p.userId, p]));

  const candidates: CandidateMatch[] = [];
  for (const c of shortlist) {
    const person = byId.get(c.userId);
    if (!person) continue;
    const profile = await getProfile(db, c.userId);
    const summary = cardSummary(profile);
    const name = shownName(person.displayName, person.isPublic, person.accountName);
    candidates.push({
      userId: c.userId,
      name,
      initials: name
        .split(/\s+/)
        .slice(0, 2)
        .map((w) => w[0]?.toUpperCase() ?? "")
        .join(""),
      headline: profile.headline,
      handle: person.isPublic ? person.handle : null,
      tier: summary.rarity,
      strength: summary.strength,
      verified: summary.verified,
      score: Math.round((c.matched.length / jobSkills.length) * 100),
      matched: c.matched,
      missing: jobSkills.filter((s) => !c.matched.includes(s)),
      workPref: profile.remotePref,
      locations: profile.locations,
      recent: profile.blocks
        .filter((b) => b.type !== "break")
        .slice(0, 3)
        .map((b) => ({ title: b.title, org: b.org, type: b.type })),
      activeAt: c.activeAt,
      invited: invited.has(c.userId),
      declined: invited.get(c.userId) === "not_interested",
    });
  }
  // Skill match first; among equals, verified and complete profiles rise.
  candidates.sort(
    (a, b) =>
      b.score - a.score ||
      b.verified - a.verified ||
      b.strength - a.strength ||
      b.activeAt.getTime() - a.activeAt.getTime(),
  );
  return { jobSkills, candidates: candidates.slice(0, limit) };
}

/** Strong matches per job, for the dashboard. Loads the candidate pool once for all jobs. */
export async function matchCounts(db: Db, companyId: string): Promise<Map<string, number>> {
  if (!UUID.test(companyId)) return new Map();
  const rows = await db
    .select({
      id: jobs.id,
      title: jobs.title,
      text: jobs.descriptionText,
      max: jobs.salaryMax,
      period: jobs.salaryPeriod,
    })
    .from(jobs)
    .where(
      and(
        eq(jobs.companyId, companyId),
        isNull(jobs.closedAt),
        isNull(jobs.hiddenAt),
        // Live listings only, as in matchCandidates.
        or(isNull(jobs.reviewStatus), eq(jobs.reviewStatus, "approved")),
      ),
    );
  const pool = await candidatePool(db);
  const out = new Map<string, number>();
  for (const j of rows) {
    const wanted = skillsInText(`${j.title}\n${j.text}`);
    const maxAnnual = annual(j.max, j.period);
    let n = 0;
    if (wanted.length) {
      for (const e of pool.values()) {
        if (!payFits(e, maxAnnual)) continue;
        const hit = wanted.filter((s) => e.skills.has(s)).length;
        if ((hit / wanted.length) * 100 >= STRONG_MATCH) n++;
      }
    }
    out.set(j.id, n);
  }
  return out;
}

// --- Invites ----------------------------------------------------------------------------------

export type InviteResult =
  | { ok: true; email: string; firstName: string | null; jobTitle: string; companyName: string }
  | { ok: false; message: string };

/** Invite an open-to-work candidate to apply. They get an email; the employer never sees it. */
export async function inviteCandidate(
  db: Db,
  input: { companyId: string; jobId: string; userId: string; invitedBy: string; note?: string },
): Promise<InviteResult> {
  const job = await ownJob(db, input.companyId, input.jobId);
  if (!job || statusOf(job) !== "live")
    return { ok: false, message: "Only live listings can send invites." };
  if (!UUID.test(input.userId)) return { ok: false, message: "That candidate wasn’t found." };
  const [person] = await db
    .select({ email: users.email, name: users.name, open: profiles.visibleToRecruiters })
    .from(users)
    .innerJoin(profiles, eq(profiles.userId, users.id))
    .where(and(eq(users.id, input.userId), isNull(users.deletedAt)));
  if (!person?.open) return { ok: false, message: "That candidate isn’t open to work any more." };
  const note = input.note?.trim().slice(0, 500) || null;
  const rows = await db
    .insert(jobInvites)
    .values({
      jobId: input.jobId,
      userId: input.userId,
      companyId: input.companyId,
      invitedBy: input.invitedBy,
      note,
    })
    .onConflictDoNothing()
    .returning({ id: jobInvites.id });
  if (!rows.length)
    return { ok: false, message: "You’ve already invited this person to this role." };
  const [company] = await db
    .select({ name: companies.name })
    .from(companies)
    .where(eq(companies.id, input.companyId));
  return {
    ok: true,
    email: person.email,
    firstName: person.name?.trim().split(/\s+/)[0] ?? null,
    jobTitle: job.title,
    companyName: company?.name ?? "A company",
  };
}

export interface ReceivedInvite {
  jobId: string;
  title: string;
  company: string;
  note: string | null;
  at: Date;
  open: boolean;
  /** Their reply, if any. */
  response: "not_interested" | null;
}

/** Invites a candidate has received, newest first. */
export async function invitesFor(db: Db, userId: string): Promise<ReceivedInvite[]> {
  const rows = await db
    .select({
      jobId: jobs.id,
      title: jobs.title,
      company: companies.name,
      note: jobInvites.note,
      at: jobInvites.createdAt,
      response: jobInvites.response,
      closedAt: jobs.closedAt,
      hiddenAt: jobs.hiddenAt,
    })
    .from(jobInvites)
    .innerJoin(jobs, eq(jobs.id, jobInvites.jobId))
    .innerJoin(companies, eq(companies.id, jobInvites.companyId))
    .where(eq(jobInvites.userId, userId))
    .orderBy(sql`${jobInvites.createdAt} desc`);
  return rows.map((r) => ({
    jobId: r.jobId,
    title: r.title,
    company: r.company,
    note: r.note,
    at: r.at,
    open: !r.closedAt && !r.hiddenAt,
    response: r.response === "not_interested" ? ("not_interested" as const) : null,
  }));
}

/**
 * The candidate says they're not interested. The employer sees the reply on the role page (and is
 * notified), and won't be able to invite them to that role again. Returns who to notify.
 */
export async function declineInvite(
  db: Db,
  userId: string,
  jobId: string,
  now = new Date(),
): Promise<{ invitedBy: string | null; companyId: string; jobTitle: string } | null> {
  if (!UUID.test(jobId)) return null;
  const [row] = await db
    .update(jobInvites)
    .set({ response: "not_interested", respondedAt: now })
    .where(
      and(eq(jobInvites.userId, userId), eq(jobInvites.jobId, jobId), isNull(jobInvites.response)),
    )
    .returning({ invitedBy: jobInvites.invitedBy, companyId: jobInvites.companyId });
  if (!row) return null;
  const [job] = await db.select({ title: jobs.title }).from(jobs).where(eq(jobs.id, jobId));
  return { invitedBy: row.invitedBy, companyId: row.companyId, jobTitle: job?.title ?? "" };
}
