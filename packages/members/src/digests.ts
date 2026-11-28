/**
 * Daily nudges that bring people back: new jobs that match their skills, and saved jobs that
 * closed. Run by the worker; each person gets at most one "new matches" notification a day.
 */
import {
  blockSkills,
  jobs,
  profileBlocks,
  profiles,
  savedJobs,
  skills,
  users,
  type Db,
} from "@samepath/db";
import { and, eq, gte, isNull, sql } from "drizzle-orm";
import { notify, type PushSender } from "./notifications.js";
import { skillKey, skillsInText } from "./skill-text.js";

const DAY = 86_400_000;
const LISTED = sql`${jobs.hiddenAt} is null and (${jobs.reviewStatus} is null or ${jobs.reviewStatus} = 'approved')`;

/** A job matches someone when they have at least two of its skills and at least half of them. */
export function isStrongMatch(jobSkills: string[], mine: Set<string>): boolean {
  const hit = jobSkills.filter((s) => mine.has(s)).length;
  return hit >= 2 && hit / jobSkills.length >= 0.5;
}

/** Everyone's profile skills, as comparable keys. */
export async function profileSkillSets(db: Db): Promise<Map<string, Set<string>>> {
  const rows = await db
    .select({ userId: profiles.userId, skill: skills.canonicalName })
    .from(profiles)
    .innerJoin(users, eq(users.id, profiles.userId))
    .innerJoin(profileBlocks, eq(profileBlocks.profileId, profiles.userId))
    .innerJoin(blockSkills, eq(blockSkills.blockId, profileBlocks.id))
    .innerJoin(skills, eq(skills.id, blockSkills.skillId))
    .where(isNull(users.deletedAt));
  const out = new Map<string, Set<string>>();
  for (const r of rows) {
    const set = out.get(r.userId) ?? new Set<string>();
    set.add(skillKey(r.skill));
    out.set(r.userId, set);
  }
  return out;
}

export async function notifyNewMatches(
  db: Db,
  opts: { now?: Date; push?: PushSender | null } = {},
): Promise<number> {
  const now = opts.now ?? new Date();
  const fresh = await db
    .select({ id: jobs.id, title: jobs.title, text: jobs.descriptionText })
    .from(jobs)
    .where(
      and(isNull(jobs.closedAt), LISTED, gte(jobs.firstSeenAt, new Date(now.getTime() - DAY))),
    );
  const wanted = fresh
    .map((j) => skillsInText(`${j.title}\n${j.text}`))
    .map((s, i) => ({ id: fresh[i]?.id ?? "", skills: s }))
    .filter((j) => j.skills.length);
  if (!wanted.length) return 0;
  const day = now.toISOString().slice(0, 10);
  let sent = 0;
  for (const [userId, mine] of await profileSkillSets(db)) {
    const n = wanted.filter((j) => isStrongMatch(j.skills, mine)).length;
    if (!n) continue;
    const made = await notify(
      db,
      {
        userId,
        type: "matches",
        title:
          n === 1 ? "A new job matches your skills" : `${String(n)} new jobs match your skills`,
        body: "Posted in the last day, with pay shown.",
        url: "/?feed=for-you",
        dedupeKey: `matches:${day}`,
      },
      { push: opts.push ?? null },
    );
    if (made) sent++;
  }
  return sent;
}

export async function notifySavedJobsClosed(
  db: Db,
  opts: { now?: Date; push?: PushSender | null } = {},
): Promise<number> {
  const now = opts.now ?? new Date();
  const rows = await db
    .select({ userId: savedJobs.userId, jobId: jobs.id, title: jobs.title })
    .from(savedJobs)
    .innerJoin(jobs, eq(jobs.id, savedJobs.jobId))
    .innerJoin(users, eq(users.id, savedJobs.userId))
    .where(and(isNull(users.deletedAt), gte(jobs.closedAt, new Date(now.getTime() - DAY))));
  let sent = 0;
  for (const r of rows) {
    const made = await notify(
      db,
      {
        userId: r.userId,
        type: "saved_job",
        title: `A job you saved closed: ${r.title}`,
        body: "See similar roles that are still open.",
        url: `/saved`,
        dedupeKey: `saved_job_closed:${r.jobId}`,
      },
      { push: opts.push ?? null },
    );
    if (made) sent++;
  }
  return sent;
}
