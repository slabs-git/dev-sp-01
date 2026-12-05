/**
 * New-match alerts for hiring teams. Once a day the worker looks at every live role, finds the
 * open-to-work people who are a strong match and haven't been surfaced before, and tells the
 * role's team: a notification each, and one email per person covering all their roles.
 */
import {
  companies,
  companyMembers,
  jobCollaborators,
  jobInvites,
  jobMatchAlerts,
  jobs,
  pipelineEntries,
  users,
  type Db,
} from "@samepath/db";
import { getNotificationPrefs, notify, type PushSender } from "@samepath/members";
import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import { strongMatchIds } from "./insights.js";
import { canManage } from "./team.js";

export interface CandidateDigest {
  userId: string;
  email: string;
  firstName: string | null;
  companyId: string;
  companyName: string;
  roles: { jobId: string; title: string; count: number }[];
}

const LISTED = sql`${jobs.closedAt} is null and ${jobs.hiddenAt} is null and (${jobs.reviewStatus} is null or ${jobs.reviewStatus} = 'approved')`;

export async function notifyNewCandidates(
  db: Db,
  opts: { now?: Date; push?: PushSender | null } = {},
): Promise<{ roles: number; notified: number; digests: CandidateDigest[] }> {
  const now = opts.now ?? new Date();
  const day = now.toISOString().slice(0, 10);
  // Only roles someone is there to hear about.
  const live = await db
    .select({
      id: jobs.id,
      companyId: jobs.companyId,
      companyName: companies.name,
      title: jobs.title,
      text: jobs.descriptionText,
      max: jobs.salaryMax,
      period: jobs.salaryPeriod,
    })
    .from(jobs)
    .innerJoin(companies, eq(companies.id, jobs.companyId))
    .where(
      and(
        LISTED,
        sql`exists (select 1 from ${companyMembers} cm where cm.company_id = ${jobs.companyId})`,
      ),
    )
    // Oldest role first, so digests list roles in a stable order.
    .orderBy(jobs.firstSeenAt, jobs.id);
  if (!live.length) return { roles: 0, notified: 0, digests: [] };
  const strong = await strongMatchIds(db, live);
  const jobIds = live.map((j) => j.id);
  const known = new Set<string>();
  for (const table of [jobMatchAlerts, pipelineEntries, jobInvites]) {
    const rows = await db
      .select({ jobId: table.jobId, userId: table.userId })
      .from(table)
      .where(inArray(table.jobId, jobIds));
    for (const r of rows) known.add(`${r.jobId}:${r.userId}`);
  }

  const team = await db
    .select({
      companyId: companyMembers.companyId,
      userId: users.id,
      email: users.email,
      name: users.name,
      role: companyMembers.role,
    })
    .from(companyMembers)
    .innerJoin(users, eq(users.id, companyMembers.userId))
    .where(
      and(
        isNull(users.deletedAt),
        inArray(companyMembers.companyId, [...new Set(live.map((j) => j.companyId))]),
      ),
    );
  const seats = new Set(
    (
      await db
        .select({ jobId: jobCollaborators.jobId, userId: jobCollaborators.userId })
        .from(jobCollaborators)
        .where(inArray(jobCollaborators.jobId, jobIds))
    ).map((s) => `${s.jobId}:${s.userId}`),
  );

  const digests = new Map<string, CandidateDigest>();
  let roles = 0;
  let notified = 0;
  for (const job of live) {
    const fresh = (strong.get(job.id) ?? []).filter((id) => !known.has(`${job.id}:${id}`));
    if (!fresh.length) continue;
    await db
      .insert(jobMatchAlerts)
      .values(fresh.map((userId) => ({ jobId: job.id, userId, createdAt: now })))
      .onConflictDoNothing();
    roles++;
    const n = fresh.length;
    for (const person of team) {
      if (person.companyId !== job.companyId) continue;
      if (!canManage(person.role) && !seats.has(`${job.id}:${person.userId}`)) continue;
      const made = await notify(
        db,
        {
          userId: person.userId,
          type: "new_candidates",
          title: `${String(n)} new strong ${n === 1 ? "match" : "matches"} for ${job.title}`,
          body: "Open to work, with half the role’s skills or more.",
          url: `/employers/jobs/${job.id}?company=${job.companyId}#candidates`,
          dedupeKey: `new_candidates:${job.id}:${day}`,
        },
        { push: opts.push ?? null },
      );
      if (!made) continue;
      notified++;
      const key = `${person.userId}:${job.companyId}`;
      const digest = digests.get(key) ?? {
        userId: person.userId,
        email: person.email,
        firstName: person.name?.trim().split(/\s+/)[0] ?? null,
        companyId: job.companyId,
        companyName: job.companyName,
        roles: [],
      };
      digest.roles.push({ jobId: job.id, title: job.title, count: n });
      digests.set(key, digest);
    }
  }
  // People who muted this type still get the bell entry, but no email.
  const out: CandidateDigest[] = [];
  for (const d of digests.values()) {
    const prefs = await getNotificationPrefs(db, d.userId);
    if (!prefs.muted.includes("new_candidates")) out.push(d);
  }
  return { roles, notified, digests: out };
}
