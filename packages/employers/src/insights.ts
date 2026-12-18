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
  inviteMessages,
  jobInvites,
  jobMatchAlerts,
  jobs,
  pipelineEntries,
  pipelineEvents,
  profileBlocks,
  profiles,
  skills,
  users,
  type Db,
} from "@samepath/db";
import {
  cardSummary,
  getProfile,
  getProfiles,
  roleFit,
  roleSkills,
  skillKey,
  skillLabel,
  skillsInText,
  type Profile,
  type ProofLevel,
  type Rarity,
} from "@samepath/members";
import { and, eq, gte, inArray, isNull, or, sql } from "drizzle-orm";

const DAY = 86_400_000;
const UUID = /^[0-9a-f-]{36}$/i;

/** Why a candidate said no, when they chose to say. Shown to employers only as totals. */
export const DECLINE_REASONS = ["pay", "location", "timing", "role", "company", "other"] as const;
export type DeclineReason = (typeof DECLINE_REASONS)[number];
export const DECLINE_REASON_LABEL: Record<DeclineReason, string> = {
  pay: "The pay",
  location: "Location or remote setup",
  timing: "Not the right time",
  role: "The role isn’t a fit",
  company: "The company isn’t a fit",
  other: "Something else",
};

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

export async function ownJob(db: Db, companyId: string, jobId: string) {
  if (!UUID.test(jobId) || !UUID.test(companyId)) return undefined;
  const [row] = await db
    .select()
    .from(jobs)
    .where(and(eq(jobs.id, jobId), eq(jobs.companyId, companyId)));
  return row;
}

export function statusOf(j: {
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

/** The few facts every page about a role shows in its header. */
export type RoleSummary = Pick<
  JobInsights,
  "id" | "title" | "location" | "status" | "source" | "daysLive"
>;

export async function roleSummary(
  db: Db,
  companyId: string,
  jobId: string,
  now = new Date(),
): Promise<RoleSummary | null> {
  const job = await ownJob(db, companyId, jobId);
  if (!job) return null;
  const [source] = await db
    .select({ kind: sources.kind })
    .from(sources)
    .where(eq(sources.id, job.sourceId));
  const started = job.postedAt ?? job.firstSeenAt;
  return {
    id: job.id,
    title: job.title,
    location: job.location,
    status: statusOf(job),
    source: source?.kind === "direct" ? "direct" : "imported",
    daysLive:
      job.closedAt || !job.postedAt
        ? null
        : Math.max(0, Math.floor((now.getTime() - started.getTime()) / DAY)),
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

export type Stage =
  | "shortlisted"
  | "contacted"
  | "applied"
  | "screening"
  | "interviewing"
  | "offer"
  | "hired"
  | "passed";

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
  /** Matched skills that a milestone shows or something backs. */
  proven: string[];
  /** Proof level for each matched skill. */
  levels: Record<string, ProofLevel>;
  workPref: "remote" | "hybrid" | "onsite" | "unknown";
  locations: string[];
  recent: { title: string; org: string | null; type: string }[];
  invited: boolean;
  /** Last profile update. */
  activeAt: Date;
  /** They replied "not interested" to your invite. */
  declined: boolean;
  /** They replied "interested": a conversation is open. */
  interested: boolean;
  /** Where they are in this role's pipeline, if anywhere. */
  stage: Stage | null;
  /** Surfaced as a strong match in the last few days and not yet acted on. */
  isNew: boolean;
  /**
   * They've since turned "open to work" off. Unless they said they're interested, only their name
   * stays visible and the rest of this is blank.
   */
  hidden: boolean;
}

/** How long a newly surfaced match keeps its "New" flag. */
export const NEW_MATCH_DAYS = 3;

export const shownName = (
  displayName: string | null,
  isPublic: boolean,
  accountName: string | null,
) => {
  if (isPublic && displayName) return displayName;
  const parts = (accountName ?? "").trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "Open-to-work member";
  const [first = "", last = ""] = [parts[0], parts.length > 1 ? parts[parts.length - 1] : ""];
  return last ? `${first} ${last.charAt(0).toUpperCase()}.` : first;
};

const initialsOf = (name: string) =>
  name
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? "")
    .join("");

/** The skills a role is measured on: its must-haves, or the skills found in its text. */
export const jobSkillsOf = (job: {
  title: string;
  descriptionText: string;
  mustHaveSkills?: string[] | null;
}) => roleSkills(job.mustHaveSkills, skillsInText(`${job.title}\n${job.descriptionText}`));

/** Skill match first, then how many of those skills have proof; verified and complete profiles next. */
export const byBestMatch = (a: CandidateMatch, b: CandidateMatch) =>
  b.score - a.score ||
  b.proven.length - a.proven.length ||
  b.verified - a.verified ||
  b.strength - a.strength ||
  b.activeAt.getTime() - a.activeAt.getTime();

/**
 * What an employer may see of these people for one role: skills against the listing, profile
 * strength and proof, and where things stand between them (invite, reply, pipeline stage).
 */
export async function describeCandidates(
  db: Db,
  jobId: string,
  jobSkills: string[],
  userIds: string[],
  now = new Date(),
  /** Profiles already loaded, e.g. once for a whole company's pipeline; the rest load in a batch. */
  loaded?: Map<string, Profile>,
): Promise<CandidateMatch[]> {
  if (!userIds.length) return [];
  const [invites, staged, alerted, people] = await Promise.all([
    db
      .select({ userId: jobInvites.userId, response: jobInvites.response })
      .from(jobInvites)
      .where(eq(jobInvites.jobId, jobId)),
    db
      .select({
        userId: pipelineEntries.userId,
        stage: pipelineEntries.stage,
        source: pipelineEntries.source,
      })
      .from(pipelineEntries)
      .where(eq(pipelineEntries.jobId, jobId)),
    db
      .select({ userId: jobMatchAlerts.userId, at: jobMatchAlerts.createdAt })
      .from(jobMatchAlerts)
      .where(eq(jobMatchAlerts.jobId, jobId)),
    db
      .select({
        userId: users.id,
        accountName: users.name,
        displayName: profiles.displayName,
        handle: profiles.handle,
        isPublic: profiles.isPublic,
        open: profiles.visibleToRecruiters,
        activeAt: profiles.updatedAt,
      })
      .from(users)
      .innerJoin(profiles, eq(profiles.userId, users.id))
      .where(and(inArray(users.id, userIds), isNull(users.deletedAt))),
  ]);
  const invited = new Map(invites.map((r) => [r.userId, r.response]));
  const stages = new Map(staged.map((r) => [r.userId, r.stage as Stage]));
  // Applying is consent to be seen by that company for that role, open to work or not.
  const applied = new Set(staged.filter((r) => r.source === "applied").map((r) => r.userId));
  const alerts = new Map(alerted.map((r) => [r.userId, r.at]));
  const byId = new Map(people.map((p) => [p.userId, p]));
  const shown = (userId: string) => {
    const person = byId.get(userId);
    return !!person && (person.open || invited.get(userId) === "interested" || applied.has(userId));
  };
  const toLoad = userIds.filter((id) => shown(id) && !loaded?.has(id));
  const fetched = await getProfiles(db, toLoad);
  const profileOf = (id: string) => loaded?.get(id) ?? fetched.get(id);

  const out: CandidateMatch[] = [];
  for (const userId of userIds) {
    const person = byId.get(userId);
    if (!person) continue;
    const name = shownName(person.displayName, person.isPublic, person.accountName);
    const response = invited.get(userId);
    const stage = stages.get(userId) ?? null;
    const alertedAt = alerts.get(userId);
    const base = {
      userId,
      name,
      initials: initialsOf(name),
      activeAt: person.activeAt,
      invited: invited.has(userId),
      declined: response === "not_interested",
      interested: response === "interested",
      stage,
      isNew:
        !stage &&
        !invited.has(userId) &&
        !!alertedAt &&
        now.getTime() - alertedAt.getTime() < NEW_MATCH_DAYS * DAY,
    };
    if (!person.open && response !== "interested" && !applied.has(userId)) {
      out.push({
        ...base,
        isNew: false,
        hidden: true,
        headline: "",
        handle: null,
        tier: "seed",
        strength: 0,
        verified: 0,
        score: 0,
        matched: [],
        missing: [],
        proven: [],
        levels: {},
        workPref: "unknown",
        locations: [],
        recent: [],
      });
      continue;
    }
    const profile = profileOf(userId) ?? (await getProfile(db, userId));
    const summary = cardSummary(profile);
    const fit = roleFit(jobSkills, profile);
    const matched = fit.matched;
    out.push({
      ...base,
      hidden: false,
      headline: profile.headline,
      handle: person.isPublic ? person.handle : null,
      tier: summary.rarity,
      strength: summary.strength,
      verified: summary.verified,
      score: jobSkills.length ? Math.round((matched.length / jobSkills.length) * 100) : 0,
      matched,
      missing: fit.missing,
      proven: fit.proven,
      levels: fit.levels,
      workPref: profile.remotePref,
      locations: profile.locations,
      recent: profile.blocks
        .filter((b) => b.type !== "break")
        .slice(0, 3)
        .map((b) => ({ title: b.title, org: b.org, type: b.type })),
    });
  }
  return out;
}

/** Open-to-work candidates for one of the company's jobs, best first. */
export async function matchCandidates(
  db: Db,
  companyId: string,
  jobId: string,
  { limit = 12, now = new Date() } = {},
): Promise<{ jobSkills: string[]; candidates: CandidateMatch[] } | null> {
  const job = await ownJob(db, companyId, jobId);
  if (!job) return null;
  const jobSkills = jobSkillsOf(job);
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
      matched: jobSkills.filter((s) => e.skills.has(s)).length,
    }))
    .filter((c) => c.matched > 0)
    .sort((a, b) => b.matched - a.matched || b.activeAt.getTime() - a.activeAt.getTime())
    .slice(0, Math.max(limit * 3, 30));
  const candidates = await describeCandidates(
    db,
    jobId,
    jobSkills,
    shortlist.map((c) => c.userId),
    now,
  );
  candidates.sort(byBestMatch);
  return { jobSkills, candidates: candidates.slice(0, limit) };
}

/**
 * Everyone open to work who is a strong match for each of these jobs (half its skills or more,
 * and the pay fits). One pass over the candidate pool for all jobs.
 */
export async function strongMatchIds(
  db: Db,
  rows: {
    id: string;
    title: string;
    text: string;
    mustHave?: string[] | null;
    max: number | null;
    period: string | null;
  }[],
): Promise<Map<string, string[]>> {
  const out = new Map<string, string[]>();
  if (!rows.length) return out;
  const pool = await candidatePool(db);
  for (const j of rows) {
    const wanted = roleSkills(j.mustHave, skillsInText(`${j.title}\n${j.text}`));
    const maxAnnual = annual(j.max, j.period);
    const ids: string[] = [];
    if (wanted.length) {
      for (const [userId, e] of pool) {
        if (!payFits(e, maxAnnual)) continue;
        const hit = wanted.filter((s) => e.skills.has(s)).length;
        if ((hit / wanted.length) * 100 >= STRONG_MATCH) ids.push(userId);
      }
    }
    out.set(j.id, ids);
  }
  return out;
}

/** Strong matches per live job, for the dashboard. Loads the candidate pool once for all jobs. */
export async function matchCounts(db: Db, companyId: string): Promise<Map<string, number>> {
  if (!UUID.test(companyId)) return new Map();
  const rows = await db
    .select({
      id: jobs.id,
      title: jobs.title,
      text: jobs.descriptionText,
      mustHave: jobs.mustHaveSkills,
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
  const ids = await strongMatchIds(db, rows);
  return new Map([...ids].map(([id, list]) => [id, list.length]));
}

// --- Invites ----------------------------------------------------------------------------------

/** Invites a company can send in one calendar month. A cap keeps inboxes clean and replies high. */
export const INVITES_PER_MONTH = 50;

const monthStart = (now: Date) => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));

/** Invites this company has sent since the first of the month (UTC), and how many are left. */
export async function invitesThisMonth(
  db: Db,
  companyId: string,
  now = new Date(),
): Promise<{ sent: number; left: number; limit: number }> {
  const none = { sent: 0, left: INVITES_PER_MONTH, limit: INVITES_PER_MONTH };
  if (!UUID.test(companyId)) return none;
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(jobInvites)
    .where(and(eq(jobInvites.companyId, companyId), gte(jobInvites.createdAt, monthStart(now))));
  const sent = row?.n ?? 0;
  return { sent, left: Math.max(0, INVITES_PER_MONTH - sent), limit: INVITES_PER_MONTH };
}

/** "You show 4 of 5 skills this role needs: SQL, Forecasting…", or null when there's no overlap. */
export function inviteFitLine(matched: string[], wanted: string[]): string | null {
  if (!matched.length || !wanted.length) return null;
  const names = matched.slice(0, 5).map(skillLabel).join(", ");
  return `You show ${matched.length} of ${wanted.length} skill${wanted.length === 1 ? "" : "s"} this role needs: ${names}.`;
}

export type InviteResult =
  | {
      ok: true;
      inviteId: string;
      /** Why this person: their skills counted against the role's. */
      fit: string | null;
      email: string;
      firstName: string | null;
      jobTitle: string;
      companyName: string;
    }
  | { ok: false; message: string };

/** Invite an open-to-work candidate to apply. They get an email; the employer never sees it. */
export async function inviteCandidate(
  db: Db,
  input: { companyId: string; jobId: string; userId: string; invitedBy: string; note?: string },
  now = new Date(),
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
  const quota = await invitesThisMonth(db, input.companyId, now);
  if (!quota.left)
    return {
      ok: false,
      message: `You’ve sent all ${quota.limit} invites for this month. The count starts again on the 1st.`,
    };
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
  const [made] = rows;
  if (!made) return { ok: false, message: "You’ve already invited this person to this role." };
  // An invited candidate is in the pipeline as contacted (and stays further along if they were).
  const [before] = await db
    .select({ stage: pipelineEntries.stage })
    .from(pipelineEntries)
    .where(and(eq(pipelineEntries.jobId, input.jobId), eq(pipelineEntries.userId, input.userId)));
  if (!before || before.stage === "shortlisted")
    await db.insert(pipelineEvents).values({
      companyId: input.companyId,
      jobId: input.jobId,
      userId: input.userId,
      fromStage: before?.stage ?? null,
      toStage: "contacted",
      actorId: input.invitedBy,
    });
  await db
    .insert(pipelineEntries)
    .values({
      jobId: input.jobId,
      userId: input.userId,
      companyId: input.companyId,
      stage: "contacted",
      addedBy: input.invitedBy,
    })
    .onConflictDoUpdate({
      target: [pipelineEntries.jobId, pipelineEntries.userId],
      set: { stage: "contacted", stageChangedAt: new Date() },
      setWhere: eq(pipelineEntries.stage, "shortlisted"),
    });
  const [company] = await db
    .select({ name: companies.name })
    .from(companies)
    .where(eq(companies.id, input.companyId));
  const wanted = jobSkillsOf(job);
  const fit = roleFit(wanted, await getProfile(db, input.userId));
  return {
    ok: true,
    inviteId: made.id,
    fit: inviteFitLine(fit.matched, wanted),
    email: person.email,
    firstName: person.name?.trim().split(/\s+/)[0] ?? null,
    jobTitle: job.title,
    companyName: company?.name ?? "A company",
  };
}

export interface ReceivedInvite {
  id: string;
  jobId: string;
  title: string;
  company: string;
  note: string | null;
  at: Date;
  open: boolean;
  /** Their reply, if any. */
  response: "interested" | "not_interested" | null;
  /** Messages in the conversation, and whether the employer wrote last. */
  messages: number;
  awaitingYou: boolean;
}

const replyOf = (r: string | null): ReceivedInvite["response"] =>
  r === "interested" || r === "not_interested" ? r : null;

/** Invites a candidate has received, newest first. */
export async function invitesFor(db: Db, userId: string): Promise<ReceivedInvite[]> {
  const rows = await db
    .select({
      id: jobInvites.id,
      jobId: jobs.id,
      title: jobs.title,
      company: companies.name,
      note: jobInvites.note,
      at: jobInvites.createdAt,
      response: jobInvites.response,
      closedAt: jobs.closedAt,
      hiddenAt: jobs.hiddenAt,
      messages: sql<number>`(select count(*)::int from ${inviteMessages} m where m.invite_id = ${jobInvites.id})`,
      lastFromCandidate: sql<
        boolean | null
      >`(select m.from_candidate from ${inviteMessages} m where m.invite_id = ${jobInvites.id} order by m.created_at desc limit 1)`,
    })
    .from(jobInvites)
    .innerJoin(jobs, eq(jobs.id, jobInvites.jobId))
    .innerJoin(companies, eq(companies.id, jobInvites.companyId))
    .where(eq(jobInvites.userId, userId))
    .orderBy(sql`${jobInvites.createdAt} desc`);
  return rows.map((r) => ({
    id: r.id,
    jobId: r.jobId,
    title: r.title,
    company: r.company,
    note: r.note,
    at: r.at,
    open: !r.closedAt && !r.hiddenAt,
    response: replyOf(r.response),
    messages: r.messages,
    awaitingYou: r.response === "interested" && r.lastFromCandidate === false,
  }));
}

/**
 * The candidate says they're not interested, either straight away or to end a conversation. The
 * employer sees the reply (and is notified), the candidate moves to "passed" in the pipeline, and
 * the employer can't invite them to that role again. Returns who to notify.
 */
export async function declineInvite(
  db: Db,
  userId: string,
  jobId: string,
  now = new Date(),
  reason?: string,
): Promise<{ invitedBy: string | null; companyId: string; jobTitle: string } | null> {
  if (!UUID.test(jobId)) return null;
  const why = reason && (DECLINE_REASONS as readonly string[]).includes(reason) ? reason : null;
  const [row] = await db
    .update(jobInvites)
    .set({ response: "not_interested", respondedAt: now, declineReason: why })
    .where(
      and(
        eq(jobInvites.userId, userId),
        eq(jobInvites.jobId, jobId),
        sql`${jobInvites.response} is distinct from 'not_interested'`,
      ),
    )
    .returning({ invitedBy: jobInvites.invitedBy, companyId: jobInvites.companyId });
  if (!row) return null;
  await db
    .update(pipelineEntries)
    .set({ stage: "passed", stageChangedAt: now })
    .where(
      and(
        eq(pipelineEntries.jobId, jobId),
        eq(pipelineEntries.userId, userId),
        sql`${pipelineEntries.stage} <> 'hired'`,
      ),
    );
  const [job] = await db.select({ title: jobs.title }).from(jobs).where(eq(jobs.id, jobId));
  return { invitedBy: row.invitedBy, companyId: row.companyId, jobTitle: job?.title ?? "" };
}
