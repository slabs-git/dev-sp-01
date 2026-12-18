/**
 * The applicant-tracking side of the pipeline: people applying on samepath to a direct post, and
 * one view of every candidate across a company's roles.
 */
import {
  applications,
  jobs,
  pipelineEntries,
  pipelineEvents,
  profiles,
  users,
  type Db,
} from "@samepath/db";
import { and, count, eq, inArray, isNull } from "drizzle-orm";
import { getProfiles } from "@samepath/members";
import { jobPipeline, OPEN_STAGES, STAGES, type PipelineCard } from "./pipeline.js";
import { jobSkillsOf, type Stage } from "./insights.js";

const UUID = /^[0-9a-f-]{36}$/i;
export const APPLICATION_NOTE_MAX = 1500;

export type ApplyResult =
  | { ok: true; already: boolean }
  | { ok: false; reason: "not_found" | "closed" | "no_profile" | "too_long" };

/** Whether a job takes applications on samepath, and is open for them. */
export async function applyTarget(db: Db, jobId: string) {
  if (!UUID.test(jobId)) return undefined;
  const [job] = await db
    .select({
      id: jobs.id,
      title: jobs.title,
      companyId: jobs.companyId,
      applyOnSamepath: jobs.applyOnSamepath,
      descriptionText: jobs.descriptionText,
      mustHaveSkills: jobs.mustHaveSkills,
      closedAt: jobs.closedAt,
      hiddenAt: jobs.hiddenAt,
      reviewStatus: jobs.reviewStatus,
    })
    .from(jobs)
    .where(eq(jobs.id, jobId));
  if (!job?.applyOnSamepath) return undefined;
  return {
    ...job,
    /** The skills applicants are counted on: the must-haves, or those in the post. */
    wanted: jobSkillsOf(job),
    open: !job.closedAt && !job.hiddenAt && (!job.reviewStatus || job.reviewStatus === "approved"),
  };
}

/** Where this person's application to a job stands, if they've applied on samepath. */
export async function myApplication(db: Db, jobId: string, userId: string) {
  if (!UUID.test(jobId)) return undefined;
  const [row] = await db
    .select({ at: pipelineEntries.createdAt, source: pipelineEntries.source })
    .from(pipelineEntries)
    .where(and(eq(pipelineEntries.jobId, jobId), eq(pipelineEntries.userId, userId)));
  return row;
}

/**
 * Apply to a direct post on samepath. The applicant lands in the role's pipeline at "Applied"
 * (or, if the team had already sourced them, moves up to "Applied"), and the job joins their own
 * application tracker. Applying again changes nothing.
 */
export async function applyToJob(
  db: Db,
  input: { jobId: string; userId: string; note?: string; shareEmail?: boolean },
  now = new Date(),
): Promise<ApplyResult> {
  const job = await applyTarget(db, input.jobId);
  if (!job) return { ok: false, reason: "not_found" };
  if (!job.open) return { ok: false, reason: "closed" };
  const note = input.note?.trim() || null;
  if (note && note.length > APPLICATION_NOTE_MAX) return { ok: false, reason: "too_long" };
  const [person] = await db
    .select({ id: users.id })
    .from(users)
    .innerJoin(profiles, eq(profiles.userId, users.id))
    .where(and(eq(users.id, input.userId), isNull(users.deletedAt)));
  if (!person) return { ok: false, reason: "no_profile" };

  const [existing] = await db
    .select()
    .from(pipelineEntries)
    .where(and(eq(pipelineEntries.jobId, job.id), eq(pipelineEntries.userId, input.userId)));
  if (existing?.source === "applied") return { ok: true, already: true };

  if (existing) {
    // Sourced earlier: they've now applied. Only move forward, never back.
    const before = STAGES.indexOf(existing.stage as Stage);
    const moveUp = before < STAGES.indexOf("applied");
    await db
      .update(pipelineEntries)
      .set({
        source: "applied",
        applicationNote: note,
        sharedEmail: !!input.shareEmail,
        ...(moveUp ? { stage: "applied", stageChangedAt: now } : {}),
      })
      .where(eq(pipelineEntries.id, existing.id));
    if (moveUp)
      await db.insert(pipelineEvents).values({
        companyId: job.companyId,
        jobId: job.id,
        userId: input.userId,
        fromStage: existing.stage,
        toStage: "applied",
        actorId: null,
        at: now,
      });
  } else {
    await db.insert(pipelineEntries).values({
      jobId: job.id,
      userId: input.userId,
      companyId: job.companyId,
      stage: "applied",
      source: "applied",
      applicationNote: note,
      sharedEmail: !!input.shareEmail,
      createdAt: now,
      stageChangedAt: now,
    });
    await db.insert(pipelineEvents).values({
      companyId: job.companyId,
      jobId: job.id,
      userId: input.userId,
      fromStage: null,
      toStage: "applied",
      actorId: null,
      at: now,
    });
  }
  await db
    .insert(applications)
    .values({ userId: input.userId, jobId: job.id })
    .onConflictDoNothing();
  return { ok: true, already: false };
}

export interface CompanyPipelineRow extends PipelineCard {
  job: { id: string; title: string };
}

export interface CompanyPipeline {
  /** People in each stage, across the roles shown. */
  funnel: Record<Stage, number>;
  rows: CompanyPipelineRow[];
  /** Roles with anyone in their pipeline, for the role filter. */
  roles: { id: string; title: string; active: number }[];
}

/**
 * Every candidate across a company's roles, for the one-page tracker. `jobIds` narrows it to the
 * roles a hiring manager sits on.
 */
export async function companyPipeline(
  db: Db,
  companyId: string,
  viewerId: string,
  opts: { jobIds?: string[] } = {},
  now = new Date(),
): Promise<CompanyPipeline> {
  const funnel = Object.fromEntries(STAGES.map((s) => [s, 0])) as Record<Stage, number>;
  if (!UUID.test(companyId)) return { funnel, rows: [], roles: [] };
  if (opts.jobIds && !opts.jobIds.length) return { funnel, rows: [], roles: [] };
  const withPeople = await db
    .selectDistinct({ id: jobs.id, title: jobs.title })
    .from(pipelineEntries)
    .innerJoin(jobs, eq(jobs.id, pipelineEntries.jobId))
    .where(
      and(
        eq(pipelineEntries.companyId, companyId),
        opts.jobIds ? inArray(pipelineEntries.jobId, opts.jobIds) : undefined,
      ),
    );
  const rows: CompanyPipelineRow[] = [];
  const roles: CompanyPipeline["roles"] = [];
  // One batch for everyone's profile, then every role at once: someone who applied to three roles
  // is read once, and the page waits for the slowest role rather than the sum of them all.
  const people = await db
    .selectDistinct({ userId: pipelineEntries.userId })
    .from(pipelineEntries)
    .where(
      and(
        eq(pipelineEntries.companyId, companyId),
        opts.jobIds ? inArray(pipelineEntries.jobId, opts.jobIds) : undefined,
      ),
    );
  const profiles = await getProfiles(
    db,
    people.map((p) => p.userId),
  );
  const ordered = withPeople.sort((a, b) => a.title.localeCompare(b.title));
  const boards = await Promise.all(
    ordered.map((job) => jobPipeline(db, companyId, job.id, viewerId, now, profiles)),
  );
  for (const [i, job] of ordered.entries()) {
    const columns = boards[i];
    if (!columns) continue;
    let active = 0;
    for (const col of columns)
      for (const card of col.cards) {
        rows.push({ ...card, job });
        funnel[card.stage]++;
        if (OPEN_STAGES.includes(card.stage)) active++;
      }
    roles.push({ ...job, active });
  }
  return { funnel, rows, roles };
}

/** How many people are at each stage, per role: one grouped query for the roles list. */
export async function stageCounts(
  db: Db,
  companyId: string,
  opts: { jobIds?: string[] } = {},
): Promise<Map<string, Record<Stage, number>>> {
  const out = new Map<string, Record<Stage, number>>();
  if (!UUID.test(companyId) || (opts.jobIds && !opts.jobIds.length)) return out;
  const rows = await db
    .select({ jobId: pipelineEntries.jobId, stage: pipelineEntries.stage, n: count() })
    .from(pipelineEntries)
    .where(
      and(
        eq(pipelineEntries.companyId, companyId),
        opts.jobIds ? inArray(pipelineEntries.jobId, opts.jobIds) : undefined,
      ),
    )
    .groupBy(pipelineEntries.jobId, pipelineEntries.stage);
  for (const r of rows) {
    if (!(STAGES as readonly string[]).includes(r.stage)) continue;
    const c =
      out.get(r.jobId) ?? (Object.fromEntries(STAGES.map((s) => [s, 0])) as Record<Stage, number>);
    c[r.stage as Stage] = r.n;
    out.set(r.jobId, c);
  }
  return out;
}
