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
  pipelineEvents,
  profiles,
  users,
  type Db,
} from "@samepath/db";
import {
  getProfile,
  skillProof,
  type Profile,
  type ProofEvidence,
  type ProofLevel,
} from "@samepath/members";
import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";
import {
  byBestMatch,
  describeCandidates,
  jobSkillsOf,
  ownJob,
  type CandidateMatch,
  type Stage,
} from "./insights.js";

const UUID = /^[0-9a-f-]{36}$/i;
const DAY = 86_400_000;

/** The stages a candidate moves through, in order. Hired and passed close the record. */
export const STAGES = [
  "shortlisted",
  "contacted",
  "applied",
  "screening",
  "interviewing",
  "offer",
  "hired",
  "passed",
] as const;
export const STAGE_LABEL: Record<Stage, string> = {
  shortlisted: "Shortlisted",
  contacted: "Contacted",
  applied: "New",
  screening: "Screening",
  interviewing: "Interviewing",
  offer: "Offer",
  hired: "Hired",
  passed: "Passed",
};
/** One line under each column title on the board. */
export const STAGE_HINT: Record<Stage, string> = {
  shortlisted: "Sourced, worth a closer look",
  contacted: "Invited to apply",
  applied: "Applied, not reviewed yet",
  screening: "First call or review",
  interviewing: "In your interviews",
  offer: "Offer out",
  hired: "Offer accepted",
  passed: "Not this time",
};
/** The stages the board always shows: from applying to hired. Sourcing stages show only when used. */
export const CORE_STAGES = ["applied", "screening", "interviewing", "offer", "hired"] as const;
/** The one-click next step from each open stage. */
export const NEXT_STAGE: Partial<Record<Stage, Stage>> = {
  shortlisted: "contacted",
  contacted: "screening",
  applied: "screening",
  screening: "interviewing",
  interviewing: "offer",
  offer: "hired",
};
/** Stages still in play. */
export const OPEN_STAGES: readonly Stage[] = STAGES.filter((s) => s !== "hired" && s !== "passed");
/** Days in one open stage after which a card is flagged as waiting too long. */
export const STALE_DAYS = 7;
/** Why the team passed, kept private to the company. */
export const PASS_REASONS = [
  "Skills don’t match",
  "Not enough experience",
  "Pay expectations",
  "Location or work setup",
  "Withdrew",
  "Hired someone else",
  "Didn’t respond",
  "Other",
] as const;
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
  now = new Date(),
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
    .onConflictDoNothing()
    .returning({ id: pipelineEntries.id })
    .then(async (rows) => {
      if (rows.length)
        await db.insert(pipelineEvents).values({
          companyId: input.companyId,
          jobId: input.jobId,
          userId: input.userId,
          fromStage: null,
          toStage: "shortlisted",
          actorId: input.addedBy,
          at: now,
        });
    });
  return { ok: true };
}

/** Move someone to another stage, logging the move. A pass can carry a reason. */
export async function moveCandidate(
  db: Db,
  input: {
    companyId: string;
    jobId: string;
    userId: string;
    stage: string;
    actorId?: string | null;
    reason?: string | null;
  },
  now = new Date(),
): Promise<boolean> {
  if (!isStage(input.stage) || !UUID.test(input.jobId) || !UUID.test(input.userId)) return false;
  const scope = and(
    eq(pipelineEntries.companyId, input.companyId),
    eq(pipelineEntries.jobId, input.jobId),
    eq(pipelineEntries.userId, input.userId),
  );
  const [current] = await db
    .select({ stage: pipelineEntries.stage })
    .from(pipelineEntries)
    .where(scope);
  if (!current) return false;
  const reason = input.stage === "passed" ? input.reason?.trim().slice(0, 200) || null : null;
  if (current.stage === input.stage) {
    if (input.stage === "passed" && reason)
      await db.update(pipelineEntries).set({ passReason: reason }).where(scope);
    return true;
  }
  await db
    .update(pipelineEntries)
    .set({ stage: input.stage, stageChangedAt: now, passReason: reason })
    .where(scope);
  await db.insert(pipelineEvents).values({
    companyId: input.companyId,
    jobId: input.jobId,
    userId: input.userId,
    fromStage: current.stage,
    toStage: input.stage,
    actorId: input.actorId ?? null,
    at: now,
  });
  return true;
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
  await db
    .delete(pipelineEvents)
    .where(
      and(
        eq(pipelineEvents.companyId, companyId),
        eq(pipelineEvents.jobId, jobId),
        eq(pipelineEvents.userId, userId),
      ),
    );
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
  /** Whole days in the current stage. */
  daysInStage: number;
  /** Still in play and sitting in one stage longer than STALE_DAYS. */
  stale: boolean;
  /** "applied" when they applied on samepath, "sourced" when the team added them. */
  source: "applied" | "sourced";
  passReason: string | null;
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
  /** Profiles already loaded for a company-wide list, so each person is read once. */
  profiles?: Map<string, Profile>,
): Promise<PipelineColumn[] | null> {
  const job = await ownJob(db, companyId, jobId);
  if (!job) return null;
  const entries = await db
    .select()
    .from(pipelineEntries)
    .where(and(eq(pipelineEntries.jobId, jobId), eq(pipelineEntries.companyId, companyId)))
    .orderBy(asc(pipelineEntries.createdAt));
  const ids = entries.map((e) => e.userId);
  const jobSkills = jobSkillsOf(job);
  const [described, votes, notes, lastMessages] = await Promise.all([
    describeCandidates(db, jobId, jobSkills, ids, now, profiles),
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
    const daysInStage = Math.max(0, Math.floor((now.getTime() - e.stageChangedAt.getTime()) / DAY));
    cards.push({
      candidate,
      stage: e.stage,
      addedAt: e.createdAt,
      stageChangedAt: e.stageChangedAt,
      daysInStage,
      stale: OPEN_STAGES.includes(e.stage) && daysInStage > STALE_DAYS,
      source: e.source === "applied" ? "applied" : "sourced",
      passReason: e.passReason,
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
          Number(b.stale) - Number(a.stale) ||
          Number(b.candidate.interested) - Number(a.candidate.interested) ||
          byBestMatch(a.candidate, b.candidate),
      ),
  }));
}

export interface StageEvent {
  from: Stage | null;
  to: Stage;
  /** Who moved them; null when they applied or the teammate has left. */
  by: string | null;
  at: Date;
}

export interface CandidateDetail {
  candidate: CandidateMatch;
  stage: Stage | null;
  /** How they came in, if they're in the pipeline. */
  source: "applied" | "sourced" | null;
  /** What they wrote when applying. */
  applicationNote: string | null;
  /** Their email, only when they chose to share it when applying. */
  email: string | null;
  passReason: string | null;
  /** Every stage change, oldest first. */
  history: StageEvent[];
  jobSkills: string[];
  /**
   * Each skill the role needs with the strongest evidence this person has for it. A null level is
   * a gap: the question to ask in screening.
   */
  proof: { skill: string; level: ProofLevel | null; evidence: ProofEvidence[] }[];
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
  const jobSkills = jobSkillsOf(job);
  const [candidate] = await describeCandidates(db, jobId, jobSkills, [userId], now);
  if (!candidate) return null;
  // Only people the company has a reason to look at: matches they could see anyway, or people
  // already in the pipeline or invited.
  if (candidate.hidden && !candidate.stage && !candidate.invited) return null;
  const scope = (t: typeof candidateNotes | typeof candidateVotes) =>
    and(eq(t.companyId, companyId), eq(t.jobId, jobId), eq(t.userId, userId));
  const [votes, notes, entry, events] = await Promise.all([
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
    db
      .select({
        source: pipelineEntries.source,
        note: pipelineEntries.applicationNote,
        shared: pipelineEntries.sharedEmail,
        passReason: pipelineEntries.passReason,
        email: users.email,
      })
      .from(pipelineEntries)
      .innerJoin(users, eq(users.id, pipelineEntries.userId))
      .where(
        and(
          eq(pipelineEntries.companyId, companyId),
          eq(pipelineEntries.jobId, jobId),
          eq(pipelineEntries.userId, userId),
        ),
      ),
    db
      .select({
        from: pipelineEvents.fromStage,
        to: pipelineEvents.toStage,
        at: pipelineEvents.at,
        actorId: pipelineEvents.actorId,
        name: users.name,
        email: users.email,
      })
      .from(pipelineEvents)
      .leftJoin(users, eq(users.id, pipelineEvents.actorId))
      .where(
        and(
          eq(pipelineEvents.companyId, companyId),
          eq(pipelineEvents.jobId, jobId),
          eq(pipelineEvents.userId, userId),
        ),
      )
      .orderBy(asc(pipelineEvents.at)),
  ]);
  const [e] = entry;
  const theirs = candidate.hidden ? null : skillProof(await getProfile(db, userId));
  return {
    candidate,
    proof: theirs
      ? jobSkills.map((skill) => ({
          skill,
          level: theirs.get(skill)?.level ?? null,
          evidence: (theirs.get(skill)?.evidence ?? []).slice(0, 2),
        }))
      : [],
    stage: candidate.stage,
    source: e ? (e.source === "applied" ? "applied" : "sourced") : null,
    applicationNote: e?.note ?? null,
    email: e?.shared ? e.email : null,
    passReason: e?.passReason ?? null,
    history: events.flatMap((ev): StageEvent[] =>
      isStage(ev.to)
        ? [
            {
              from: ev.from && isStage(ev.from) ? ev.from : null,
              to: ev.to,
              by: ev.actorId && ev.email ? teammateName(ev.name, ev.email) : null,
              at: ev.at,
            },
          ]
        : [],
    ),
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
