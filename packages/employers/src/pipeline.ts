/**
 * A role's hiring pipeline: who the team has shortlisted, how far each person has got, and what
 * the team thinks of them. Everything here is private to the company. Candidates never see their
 * stage, the notes or the votes.
 */
import {
  candidateNotes,
  candidateVotes,
  inviteMessages,
  jobInvites,
  pipelineEntries,
  profiles,
  users,
  type Db,
} from "@samepath/db";
import { skillsInText } from "@samepath/members";
import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";
import {
  byBestMatch,
  describeCandidates,
  ownJob,
  type CandidateMatch,
  type Stage,
} from "./insights.js";

const UUID = /^[0-9a-f-]{36}$/i;

export const STAGES = ["shortlisted", "contacted", "interviewing", "hired", "passed"] as const;
export const STAGE_LABEL: Record<Stage, string> = {
  shortlisted: "Shortlisted",
  contacted: "Contacted",
  interviewing: "Interviewing",
  hired: "Hired",
  passed: "Passed",
};
export const isStage = (s: string): s is Stage => (STAGES as readonly string[]).includes(s);

/**
 * Whether the candidate wrote the latest message in an invite's conversation. The invite id is
 * spelled out because Drizzle drops the table name in single-table queries, which would make the
 * subquery compare against its own id.
 */
const LAST_FROM_CANDIDATE = sql<
  boolean | null
>`(select m.from_candidate from ${inviteMessages} m where m.invite_id = "job_invites"."id" order by m.created_at desc limit 1)`;

export type PipelineResult = { ok: true } | { ok: false; message: string };

/** Add an open-to-work candidate to a role's shortlist. */
export async function shortlistCandidate(
  db: Db,
  input: { companyId: string; jobId: string; userId: string; addedBy: string },
): Promise<PipelineResult> {
  const job = await ownJob(db, input.companyId, input.jobId);
  if (!job) return { ok: false, message: "That role wasn’t found." };
  if (!UUID.test(input.userId)) return { ok: false, message: "That candidate wasn’t found." };
  const [person] = await db
    .select({ open: profiles.visibleToRecruiters })
    .from(users)
    .innerJoin(profiles, eq(profiles.userId, users.id))
    .where(and(eq(users.id, input.userId), isNull(users.deletedAt)));
  if (!person?.open) return { ok: false, message: "That candidate isn’t open to work any more." };
  await db
    .insert(pipelineEntries)
    .values({
      jobId: input.jobId,
      userId: input.userId,
      companyId: input.companyId,
      stage: "shortlisted",
      addedBy: input.addedBy,
    })
    .onConflictDoNothing();
  return { ok: true };
}

/** Move someone to another stage. */
export async function moveCandidate(
  db: Db,
  input: { companyId: string; jobId: string; userId: string; stage: string },
  now = new Date(),
): Promise<boolean> {
  if (!isStage(input.stage) || !UUID.test(input.jobId) || !UUID.test(input.userId)) return false;
  const rows = await db
    .update(pipelineEntries)
    .set({ stage: input.stage, stageChangedAt: now })
    .where(
      and(
        eq(pipelineEntries.companyId, input.companyId),
        eq(pipelineEntries.jobId, input.jobId),
        eq(pipelineEntries.userId, input.userId),
      ),
    )
    .returning({ id: pipelineEntries.id });
  return rows.length > 0;
}

/** Take someone out of the pipeline. Their notes and votes go with them. */
export async function removeFromPipeline(
  db: Db,
  companyId: string,
  jobId: string,
  userId: string,
): Promise<boolean> {
  if (!UUID.test(jobId) || !UUID.test(userId)) return false;
  const rows = await db
    .delete(pipelineEntries)
    .where(
      and(
        eq(pipelineEntries.companyId, companyId),
        eq(pipelineEntries.jobId, jobId),
        eq(pipelineEntries.userId, userId),
      ),
    )
    .returning({ id: pipelineEntries.id });
  if (!rows.length) return false;
  const scope = (t: typeof candidateNotes | typeof candidateVotes) =>
    and(eq(t.companyId, companyId), eq(t.jobId, jobId), eq(t.userId, userId));
  await db.delete(candidateNotes).where(scope(candidateNotes));
  await db.delete(candidateVotes).where(scope(candidateVotes));
  return true;
}

async function inPipeline(db: Db, companyId: string, jobId: string, userId: string) {
  if (!UUID.test(jobId) || !UUID.test(userId) || !UUID.test(companyId)) return undefined;
  const [row] = await db
    .select()
    .from(pipelineEntries)
    .where(
      and(
        eq(pipelineEntries.companyId, companyId),
        eq(pipelineEntries.jobId, jobId),
        eq(pipelineEntries.userId, userId),
      ),
    );
  return row;
}

/** Leave a note for the team. Returns who added the candidate, so they can be told. */
export async function addCandidateNote(
  db: Db,
  input: { companyId: string; jobId: string; userId: string; authorId: string; body: string },
): Promise<{ ok: true; addedBy: string | null } | { ok: false; message: string }> {
  const body = input.body.trim();
  if (!body) return { ok: false, message: "Write a note first." };
  if (body.length > 2000) return { ok: false, message: "Keep notes under 2,000 characters." };
  const entry = await inPipeline(db, input.companyId, input.jobId, input.userId);
  if (!entry) return { ok: false, message: "Shortlist this candidate before leaving notes." };
  await db.insert(candidateNotes).values({
    jobId: input.jobId,
    userId: input.userId,
    companyId: input.companyId,
    authorId: input.authorId,
    body,
  });
  return { ok: true, addedBy: entry.addedBy };
}

/** A teammate's thumbs up or down; the same vote again clears it. */
export async function setCandidateVote(
  db: Db,
  input: { companyId: string; jobId: string; userId: string; authorId: string; vote: string },
  now = new Date(),
): Promise<{ ok: true; vote: "up" | "down" | null; addedBy: string | null } | { ok: false }> {
  if (input.vote !== "up" && input.vote !== "down") return { ok: false };
  const entry = await inPipeline(db, input.companyId, input.jobId, input.userId);
  if (!entry) return { ok: false };
  const mine = and(
    eq(candidateVotes.jobId, input.jobId),
    eq(candidateVotes.userId, input.userId),
    eq(candidateVotes.authorId, input.authorId),
  );
  const [current] = await db.select({ vote: candidateVotes.vote }).from(candidateVotes).where(mine);
  if (current?.vote === input.vote) {
    await db.delete(candidateVotes).where(mine);
    return { ok: true, vote: null, addedBy: entry.addedBy };
  }
  await db
    .insert(candidateVotes)
    .values({
      jobId: input.jobId,
      userId: input.userId,
      authorId: input.authorId,
      companyId: input.companyId,
      vote: input.vote,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: [candidateVotes.jobId, candidateVotes.userId, candidateVotes.authorId],
      set: { vote: input.vote, updatedAt: now },
    });
  return { ok: true, vote: input.vote, addedBy: entry.addedBy };
}

export interface PipelineCard {
  candidate: CandidateMatch;
  stage: Stage;
  addedAt: Date;
  stageChangedAt: Date;
  votes: { up: number; down: number; mine: "up" | "down" | null };
  notes: number;
  /** A conversation is open and the candidate wrote last. */
  awaitingReply: boolean;
}

export interface PipelineColumn {
  stage: Stage;
  label: string;
  cards: PipelineCard[];
}

const teammateName = (name: string | null, email: string) =>
  name?.trim() || email.split("@")[0] || "A teammate";

/** The whole pipeline for one role, a column per stage. */
export async function jobPipeline(
  db: Db,
  companyId: string,
  jobId: string,
  viewerId: string,
  now = new Date(),
): Promise<PipelineColumn[] | null> {
  const job = await ownJob(db, companyId, jobId);
  if (!job) return null;
  const entries = await db
    .select()
    .from(pipelineEntries)
    .where(and(eq(pipelineEntries.jobId, jobId), eq(pipelineEntries.companyId, companyId)))
    .orderBy(asc(pipelineEntries.createdAt));
  const ids = entries.map((e) => e.userId);
  const jobSkills = skillsInText(`${job.title}\n${job.descriptionText}`);
  const [described, votes, notes, lastMessages] = await Promise.all([
    describeCandidates(db, jobId, jobSkills, ids, now),
    ids.length
      ? db
          .select()
          .from(candidateVotes)
          .where(and(eq(candidateVotes.jobId, jobId), inArray(candidateVotes.userId, ids)))
      : [],
    ids.length
      ? db
          .select({ userId: candidateNotes.userId, n: sql<number>`count(*)::int` })
          .from(candidateNotes)
          .where(and(eq(candidateNotes.jobId, jobId), inArray(candidateNotes.userId, ids)))
          .groupBy(candidateNotes.userId)
      : [],
    db
      .select({
        userId: jobInvites.userId,
        lastFromCandidate: LAST_FROM_CANDIDATE,
      })
      .from(jobInvites)
      .where(and(eq(jobInvites.jobId, jobId), eq(jobInvites.response, "interested"))),
  ]);
  const people = new Map(described.map((c) => [c.userId, c]));
  const noteCount = new Map(notes.map((n) => [n.userId, n.n]));
  const waiting = new Set(lastMessages.filter((m) => m.lastFromCandidate).map((m) => m.userId));
  const cards: PipelineCard[] = [];
  for (const e of entries) {
    const candidate = people.get(e.userId);
    if (!candidate || !isStage(e.stage)) continue;
    const theirs = votes.filter((v) => v.userId === e.userId);
    const mine = theirs.find((v) => v.authorId === viewerId)?.vote;
    cards.push({
      candidate,
      stage: e.stage,
      addedAt: e.createdAt,
      stageChangedAt: e.stageChangedAt,
      votes: {
        up: theirs.filter((v) => v.vote === "up").length,
        down: theirs.filter((v) => v.vote === "down").length,
        mine: mine === "up" || mine === "down" ? mine : null,
      },
      notes: noteCount.get(e.userId) ?? 0,
      awaitingReply: waiting.has(e.userId),
    });
  }
  return STAGES.map((stage) => ({
    stage,
    label: STAGE_LABEL[stage],
    cards: cards
      .filter((c) => c.stage === stage)
      .sort(
        (a, b) =>
          Number(b.awaitingReply) - Number(a.awaitingReply) ||
          Number(b.candidate.interested) - Number(a.candidate.interested) ||
          byBestMatch(a.candidate, b.candidate),
      ),
  }));
}

export interface CandidateDetail {
  candidate: CandidateMatch;
  stage: Stage | null;
  jobSkills: string[];
  votes: { name: string; vote: "up" | "down"; mine: boolean }[];
  notes: { id: string; author: string; mine: boolean; body: string; at: Date }[];
}

/** One candidate for one role, with everything the team has said about them. */
export async function candidateDetail(
  db: Db,
  companyId: string,
  jobId: string,
  userId: string,
  viewerId: string,
  now = new Date(),
): Promise<CandidateDetail | null> {
  const job = await ownJob(db, companyId, jobId);
  if (!job || !UUID.test(userId)) return null;
  const jobSkills = skillsInText(`${job.title}\n${job.descriptionText}`);
  const [candidate] = await describeCandidates(db, jobId, jobSkills, [userId], now);
  if (!candidate) return null;
  // Only people the company has a reason to look at: matches they could see anyway, or people
  // already in the pipeline or invited.
  if (candidate.hidden && !candidate.stage && !candidate.invited) return null;
  const scope = (t: typeof candidateNotes | typeof candidateVotes) =>
    and(eq(t.companyId, companyId), eq(t.jobId, jobId), eq(t.userId, userId));
  const [votes, notes] = await Promise.all([
    db
      .select({
        authorId: candidateVotes.authorId,
        vote: candidateVotes.vote,
        name: users.name,
        email: users.email,
      })
      .from(candidateVotes)
      .innerJoin(users, eq(users.id, candidateVotes.authorId))
      .where(scope(candidateVotes))
      .orderBy(asc(candidateVotes.updatedAt)),
    db
      .select({
        id: candidateNotes.id,
        authorId: candidateNotes.authorId,
        body: candidateNotes.body,
        at: candidateNotes.createdAt,
        name: users.name,
        email: users.email,
      })
      .from(candidateNotes)
      .leftJoin(users, eq(users.id, candidateNotes.authorId))
      .where(scope(candidateNotes))
      .orderBy(asc(candidateNotes.createdAt)),
  ]);
  return {
    candidate,
    stage: candidate.stage,
    jobSkills,
    // Your own vote first, then the rest by name.
    votes: votes
      .flatMap((v): CandidateDetail["votes"] =>
        v.vote === "up" || v.vote === "down"
          ? [{ name: teammateName(v.name, v.email), vote: v.vote, mine: v.authorId === viewerId }]
          : [],
      )
      .sort((a, b) => Number(b.mine) - Number(a.mine) || a.name.localeCompare(b.name)),
    notes: notes.map((n) => ({
      id: n.id,
      author: n.email ? teammateName(n.name, n.email) : "A former teammate",
      mine: n.authorId === viewerId,
      body: n.body,
      at: n.at,
    })),
  };
}

export interface PipelineCount {
  /** Still in play: everyone but hired and passed. */
  active: number;
  /** Said they're interested and the conversation is open. */
  interested: number;
  /** Interested, and they wrote last. */
  awaitingReply: number;
}

/** Pipeline totals per job, for the dashboard. */
export async function pipelineCounts(
  db: Db,
  companyId: string,
): Promise<Map<string, PipelineCount>> {
  const out = new Map<string, PipelineCount>();
  if (!UUID.test(companyId)) return out;
  const at = (jobId: string) => {
    const c = out.get(jobId) ?? { active: 0, interested: 0, awaitingReply: 0 };
    out.set(jobId, c);
    return c;
  };
  const staged = await db
    .select({ jobId: pipelineEntries.jobId, n: sql<number>`count(*)::int` })
    .from(pipelineEntries)
    .where(
      and(
        eq(pipelineEntries.companyId, companyId),
        sql`${pipelineEntries.stage} not in ('hired', 'passed')`,
      ),
    )
    .groupBy(pipelineEntries.jobId);
  for (const r of staged) at(r.jobId).active = r.n;
  const replies = await db
    .select({
      jobId: jobInvites.jobId,
      lastFromCandidate: LAST_FROM_CANDIDATE,
    })
    .from(jobInvites)
    .where(and(eq(jobInvites.companyId, companyId), eq(jobInvites.response, "interested")));
  for (const r of replies) {
    const c = at(r.jobId);
    c.interested++;
    if (r.lastFromCandidate) c.awaitingReply++;
  }
  return out;
}
