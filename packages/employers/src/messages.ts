/**
 * Conversations. An employer's invite is one note; nothing more can be sent until the candidate
 * says "I'm interested". That reply opens a thread both sides can write in. The candidate can end
 * it at any time, and their email address is never shown to the employer.
 */
import {
  companies,
  inviteMessages,
  jobInvites,
  jobs,
  pipelineEntries,
  profiles,
  users,
  type Db,
} from "@samepath/db";
import { and, asc, eq, sql } from "drizzle-orm";
import { ownJob, shownName } from "./insights.js";

const UUID = /^[0-9a-f-]{36}$/i;
export const MESSAGE_MAX = 2000;
/** Several messages in a row within this window are one burst: only the first is emailed. */
const BURST_MS = 15 * 60_000;

const firstName = (name: string | null) => name?.trim().split(/\s+/)[0] ?? null;

export interface ThreadMessage {
  id: string;
  fromCandidate: boolean;
  /** As the reader should see the sender. */
  sender: string;
  body: string;
  at: Date;
}

/** Who to tell about a new message, and whether it's worth an email as well. */
export interface MessageNotice {
  inviteId: string;
  jobId: string;
  companyId: string;
  jobTitle: string;
  companyName: string;
  candidateId: string;
  candidateName: string;
  candidateEmail: string;
  /** Teammates following the thread: whoever invited them, plus anyone who has written in it. */
  team: { userId: string; email: string }[];
  senderName: string;
  body: string;
  email: boolean;
}

export type MessageResult = ({ ok: true } & MessageNotice) | { ok: false; message: string };

const cleanBody = (raw: string): { body: string } | { error: string } => {
  const body = raw.replace(/\r\n/g, "\n").trim();
  if (!body) return { error: "Write a message first." };
  if (body.length > MESSAGE_MAX)
    return { error: `Keep messages under ${MESSAGE_MAX.toLocaleString("en-US")} characters.` };
  return { body };
};

async function context(db: Db, inviteId: string) {
  const [row] = await db
    .select({
      invite: jobInvites,
      jobTitle: jobs.title,
      closedAt: jobs.closedAt,
      hiddenAt: jobs.hiddenAt,
      companyName: companies.name,
      candidateEmail: users.email,
      candidateAccountName: users.name,
      displayName: profiles.displayName,
      isPublic: profiles.isPublic,
    })
    .from(jobInvites)
    .innerJoin(jobs, eq(jobs.id, jobInvites.jobId))
    .innerJoin(companies, eq(companies.id, jobInvites.companyId))
    .innerJoin(users, eq(users.id, jobInvites.userId))
    .leftJoin(profiles, eq(profiles.userId, jobInvites.userId))
    .where(eq(jobInvites.id, inviteId));
  if (!row) return null;
  return {
    ...row,
    candidateName: shownName(row.displayName, row.isPublic ?? false, row.candidateAccountName),
  };
}

async function followers(db: Db, inviteId: string, invitedBy: string | null) {
  const rows = await db
    .selectDistinct({ userId: users.id, email: users.email })
    .from(users)
    .where(
      sql`${users.deletedAt} is null and (${users.id} = ${invitedBy} or ${users.id} in (select m.sender_id from ${inviteMessages} m where m.invite_id = ${inviteId} and not m.from_candidate))`,
    );
  return rows;
}

async function post(
  db: Db,
  ctx: NonNullable<Awaited<ReturnType<typeof context>>>,
  input: { senderId: string; fromCandidate: boolean; body: string; senderName: string },
  now: Date,
): Promise<MessageResult> {
  const [last] = await db
    .select({ fromCandidate: inviteMessages.fromCandidate, at: inviteMessages.createdAt })
    .from(inviteMessages)
    .where(eq(inviteMessages.inviteId, ctx.invite.id))
    .orderBy(sql`${inviteMessages.createdAt} desc`)
    .limit(1);
  await db.insert(inviteMessages).values({
    inviteId: ctx.invite.id,
    senderId: input.senderId,
    fromCandidate: input.fromCandidate,
    body: input.body,
    createdAt: now,
  });
  const burst =
    !!last &&
    last.fromCandidate === input.fromCandidate &&
    now.getTime() - last.at.getTime() < BURST_MS;
  return {
    ok: true,
    inviteId: ctx.invite.id,
    jobId: ctx.invite.jobId,
    companyId: ctx.invite.companyId,
    jobTitle: ctx.jobTitle,
    companyName: ctx.companyName,
    candidateId: ctx.invite.userId,
    candidateName: ctx.candidateName,
    candidateEmail: ctx.candidateEmail,
    team: await followers(db, ctx.invite.id, ctx.invite.invitedBy),
    senderName: input.senderName,
    body: input.body,
    email: !burst,
  };
}

/**
 * The candidate replies "I'm interested" to an invite, with an optional first message. They can
 * also change their mind after declining, while the role is still open.
 */
export async function replyInterested(
  db: Db,
  userId: string,
  jobId: string,
  message = "",
  now = new Date(),
): Promise<MessageResult> {
  if (!UUID.test(jobId)) return { ok: false, message: "That invitation wasn’t found." };
  const [invite] = await db
    .select({ id: jobInvites.id, response: jobInvites.response })
    .from(jobInvites)
    .where(and(eq(jobInvites.userId, userId), eq(jobInvites.jobId, jobId)));
  if (!invite) return { ok: false, message: "That invitation wasn’t found." };
  const ctx = await context(db, invite.id);
  if (!ctx) return { ok: false, message: "That invitation wasn’t found." };
  if (ctx.closedAt || ctx.hiddenAt) return { ok: false, message: "That role has closed." };
  const text = message.trim() ? cleanBody(message) : { body: "" };
  if ("error" in text) return { ok: false, message: text.error };
  if (invite.response !== "interested") {
    await db
      .update(jobInvites)
      .set({ response: "interested", respondedAt: now })
      .where(eq(jobInvites.id, invite.id));
    // Back into play if they had declined before.
    await db
      .update(pipelineEntries)
      .set({ stage: "contacted", stageChangedAt: now })
      .where(
        and(
          eq(pipelineEntries.jobId, jobId),
          eq(pipelineEntries.userId, userId),
          eq(pipelineEntries.stage, "passed"),
        ),
      );
  }
  const body = text.body || "I’m interested in this role.";
  return post(
    db,
    { ...ctx, invite: { ...ctx.invite, response: "interested" } },
    { senderId: userId, fromCandidate: true, body, senderName: ctx.candidateName },
    now,
  );
}

/** The candidate writes in a conversation they opened. */
export async function sendCandidateMessage(
  db: Db,
  input: { userId: string; inviteId: string; body: string },
  now = new Date(),
): Promise<MessageResult> {
  if (!UUID.test(input.inviteId)) return { ok: false, message: "That conversation wasn’t found." };
  const ctx = await context(db, input.inviteId);
  if (!ctx || ctx.invite.userId !== input.userId)
    return { ok: false, message: "That conversation wasn’t found." };
  if (ctx.invite.response !== "interested")
    return { ok: false, message: "Reply “I’m interested” to start the conversation." };
  const text = cleanBody(input.body);
  if ("error" in text) return { ok: false, message: text.error };
  return post(
    db,
    ctx,
    { senderId: input.userId, fromCandidate: true, body: text.body, senderName: ctx.candidateName },
    now,
  );
}

/** Someone who manages the company's hiring writes to a candidate who said they're interested. */
export async function sendEmployerMessage(
  db: Db,
  input: { companyId: string; jobId: string; candidateId: string; senderId: string; body: string },
  now = new Date(),
): Promise<MessageResult> {
  const job = await ownJob(db, input.companyId, input.jobId);
  if (!job || !UUID.test(input.candidateId))
    return { ok: false, message: "That conversation wasn’t found." };
  const [invite] = await db
    .select({ id: jobInvites.id })
    .from(jobInvites)
    .where(and(eq(jobInvites.jobId, input.jobId), eq(jobInvites.userId, input.candidateId)));
  const ctx = invite ? await context(db, invite.id) : null;
  if (!ctx) return { ok: false, message: "That conversation wasn’t found." };
  if (ctx.invite.response !== "interested")
    return {
      ok: false,
      message: "You can write once they’ve replied that they’re interested.",
    };
  const text = cleanBody(input.body);
  if ("error" in text) return { ok: false, message: text.error };
  const [sender] = await db
    .select({ name: users.name })
    .from(users)
    .where(eq(users.id, input.senderId));
  const first = firstName(sender?.name ?? null);
  return post(
    db,
    ctx,
    {
      senderId: input.senderId,
      fromCandidate: false,
      body: text.body,
      senderName: first ? `${first} at ${ctx.companyName}` : ctx.companyName,
    },
    now,
  );
}

async function messagesOf(
  db: Db,
  inviteId: string,
  names: { candidate: string; company: string },
): Promise<ThreadMessage[]> {
  const rows = await db
    .select({
      id: inviteMessages.id,
      fromCandidate: inviteMessages.fromCandidate,
      body: inviteMessages.body,
      at: inviteMessages.createdAt,
      senderName: users.name,
    })
    .from(inviteMessages)
    .leftJoin(users, eq(users.id, inviteMessages.senderId))
    .where(eq(inviteMessages.inviteId, inviteId))
    .orderBy(asc(inviteMessages.createdAt));
  return rows.map((r) => {
    const first = firstName(r.senderName);
    return {
      id: r.id,
      fromCandidate: r.fromCandidate,
      sender: r.fromCandidate
        ? names.candidate
        : first
          ? `${first} at ${names.company}`
          : names.company,
      body: r.body,
      at: r.at,
    };
  });
}

export interface CandidateThread {
  id: string;
  jobId: string;
  title: string;
  company: string;
  note: string | null;
  invitedAt: Date;
  /** The role is still listed. */
  jobOpen: boolean;
  response: "interested" | "not_interested" | null;
  /** They've shared their email address with the employer. */
  contactShared: boolean;
  messages: ThreadMessage[];
}

/** An invitation and its conversation, as the candidate sees it. */
export async function candidateThread(
  db: Db,
  userId: string,
  inviteId: string,
): Promise<CandidateThread | null> {
  if (!UUID.test(inviteId)) return null;
  const ctx = await context(db, inviteId);
  if (!ctx || ctx.invite.userId !== userId) return null;
  const r = ctx.invite.response;
  return {
    id: ctx.invite.id,
    jobId: ctx.invite.jobId,
    title: ctx.jobTitle,
    company: ctx.companyName,
    note: ctx.invite.note,
    invitedAt: ctx.invite.createdAt,
    jobOpen: !ctx.closedAt && !ctx.hiddenAt,
    response: r === "interested" || r === "not_interested" ? r : null,
    contactShared: !!ctx.invite.contactSharedAt,
    messages: await messagesOf(db, inviteId, { candidate: "You", company: ctx.companyName }),
  };
}

export interface EmployerThread {
  inviteId: string;
  note: string | null;
  invitedAt: Date;
  response: "interested" | "not_interested" | null;
  respondedAt: Date | null;
  viewedAt: Date | null;
  /** Their email address, only once they chose to share it and while they're interested. */
  contactEmail: string | null;
  messages: ThreadMessage[];
}

/** The invite and conversation with one candidate for one role, as the hiring team sees it. */
export async function employerThread(
  db: Db,
  companyId: string,
  jobId: string,
  candidateId: string,
): Promise<EmployerThread | null> {
  if (!UUID.test(jobId) || !UUID.test(candidateId) || !UUID.test(companyId)) return null;
  const [invite] = await db
    .select({ id: jobInvites.id })
    .from(jobInvites)
    .where(
      and(
        eq(jobInvites.companyId, companyId),
        eq(jobInvites.jobId, jobId),
        eq(jobInvites.userId, candidateId),
      ),
    );
  const ctx = invite ? await context(db, invite.id) : null;
  if (!ctx) return null;
  const r = ctx.invite.response;
  return {
    inviteId: ctx.invite.id,
    note: ctx.invite.note,
    invitedAt: ctx.invite.createdAt,
    response: r === "interested" || r === "not_interested" ? r : null,
    respondedAt: ctx.invite.respondedAt,
    viewedAt: ctx.invite.viewedAt,
    contactEmail: ctx.invite.contactSharedAt && r === "interested" ? ctx.candidateEmail : null,
    messages: await messagesOf(db, ctx.invite.id, {
      candidate: ctx.candidateName,
      company: ctx.companyName,
    }),
  };
}
