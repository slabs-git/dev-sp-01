/**
 * Outreach: how invites land. Templates for the notes recruiters send, whether candidates opened
 * and answered, why they said no (as totals only), and the candidate's choice to share their email.
 */
import { inviteTemplates, jobInvites, jobs, type Db } from "@samepath/db";
import { and, asc, eq, gte, isNull, sql } from "drizzle-orm";
import { DECLINE_REASONS, type DeclineReason } from "./insights.js";

const UUID = /^[0-9a-f-]{36}$/i;
const DAY = 86_400_000;
export const TEMPLATE_LIMIT = 20;

// --- Templates --------------------------------------------------------------------------------

export interface InviteTemplate {
  id: string;
  title: string;
  body: string;
}

export async function listTemplates(db: Db, companyId: string): Promise<InviteTemplate[]> {
  if (!UUID.test(companyId)) return [];
  return db
    .select({ id: inviteTemplates.id, title: inviteTemplates.title, body: inviteTemplates.body })
    .from(inviteTemplates)
    .where(eq(inviteTemplates.companyId, companyId))
    .orderBy(asc(inviteTemplates.title));
}

export type TemplateResult =
  { ok: true; id: string } | { ok: false; field: "title" | "body"; message: string };

export async function saveTemplate(
  db: Db,
  input: { companyId: string; createdBy: string; title: string; body: string },
): Promise<TemplateResult> {
  const title = input.title.trim();
  const body = input.body.replace(/\r\n/g, "\n").trim();
  if (!title) return { ok: false, field: "title", message: "Give the template a name." };
  if (title.length > 60)
    return { ok: false, field: "title", message: "Keep the name under 60 characters." };
  if (!body) return { ok: false, field: "body", message: "Write the note." };
  if (body.length > 500)
    return { ok: false, field: "body", message: "Keep notes under 500 characters." };
  const [count] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(inviteTemplates)
    .where(eq(inviteTemplates.companyId, input.companyId));
  if ((count?.n ?? 0) >= TEMPLATE_LIMIT)
    return {
      ok: false,
      field: "title",
      message: `You can keep up to ${String(TEMPLATE_LIMIT)} templates. Delete one first.`,
    };
  const [row] = await db
    .insert(inviteTemplates)
    .values({ companyId: input.companyId, createdBy: input.createdBy, title, body })
    .returning({ id: inviteTemplates.id });
  if (!row) throw new Error("template insert returned nothing");
  return { ok: true, id: row.id };
}

export async function deleteTemplate(db: Db, companyId: string, id: string): Promise<boolean> {
  if (!UUID.test(id)) return false;
  const rows = await db
    .delete(inviteTemplates)
    .where(and(eq(inviteTemplates.id, id), eq(inviteTemplates.companyId, companyId)))
    .returning({ id: inviteTemplates.id });
  return rows.length > 0;
}

/** A template with {first_name}, {role} and {company} filled in. Unknown names are left as typed. */
export function fillTemplate(
  body: string,
  values: { firstName: string | null; role: string; company: string },
): string {
  return body
    .replace(/\{first_name\}/g, values.firstName ?? "there")
    .replace(/\{role\}/g, values.role)
    .replace(/\{company\}/g, values.company);
}

/** The template's text for an invite, if the id is one of this company's. */
export async function templateBody(db: Db, companyId: string, id: string): Promise<string | null> {
  if (!UUID.test(id)) return null;
  const [row] = await db
    .select({ body: inviteTemplates.body })
    .from(inviteTemplates)
    .where(and(eq(inviteTemplates.id, id), eq(inviteTemplates.companyId, companyId)));
  return row?.body ?? null;
}

// --- Tracking ---------------------------------------------------------------------------------

/** The candidate opened their invitation. Only the first time counts. */
export async function markInviteViewed(
  db: Db,
  userId: string,
  inviteId: string,
  now = new Date(),
): Promise<void> {
  if (!UUID.test(inviteId)) return;
  await db
    .update(jobInvites)
    .set({ viewedAt: now })
    .where(
      and(eq(jobInvites.id, inviteId), eq(jobInvites.userId, userId), isNull(jobInvites.viewedAt)),
    );
}

export interface InviteStats {
  sent: number;
  viewed: number;
  interested: number;
  declined: number;
  /** Replied either way, as a share of sent; null with nothing sent. */
  responseRate: number | null;
  /** Median hours from invite to reply, with 3 or more replies. */
  medianReplyHours: number | null;
  /** The same response rate across samepath, for context. */
  siteResponseRate: number | null;
}

const median = (xs: number[]) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const h = Math.floor(s.length / 2);
  const hi = s[h] ?? 0;
  return s.length % 2 ? hi : ((s[h - 1] ?? hi) + hi) / 2;
};

/** Invites sent in the last `days` days, for a company or one of its roles. */
export async function inviteStats(
  db: Db,
  companyId: string,
  { jobId, now = new Date(), days = 90 }: { jobId?: string; now?: Date; days?: number } = {},
): Promise<InviteStats> {
  const since = new Date(now.getTime() - days * DAY);
  const empty: InviteStats = {
    sent: 0,
    viewed: 0,
    interested: 0,
    declined: 0,
    responseRate: null,
    medianReplyHours: null,
    siteResponseRate: null,
  };
  if (!UUID.test(companyId) || (jobId !== undefined && !UUID.test(jobId))) return empty;
  const rows = await db
    .select({
      viewedAt: jobInvites.viewedAt,
      response: jobInvites.response,
      createdAt: jobInvites.createdAt,
      respondedAt: jobInvites.respondedAt,
    })
    .from(jobInvites)
    .where(
      and(
        eq(jobInvites.companyId, companyId),
        jobId ? eq(jobInvites.jobId, jobId) : undefined,
        gte(jobInvites.createdAt, since),
      ),
    );
  const [site] = await db
    .select({
      sent: sql<number>`count(*)::int`,
      replied: sql<number>`count(*) filter (where ${jobInvites.response} is not null)::int`,
    })
    .from(jobInvites)
    .where(gte(jobInvites.createdAt, since));
  const replied = rows.filter((r) => r.response);
  const hours = replied.flatMap((r) =>
    r.respondedAt ? [(r.respondedAt.getTime() - r.createdAt.getTime()) / 3_600_000] : [],
  );
  return {
    sent: rows.length,
    viewed: rows.filter((r) => r.viewedAt).length,
    interested: rows.filter((r) => r.response === "interested").length,
    declined: rows.filter((r) => r.response === "not_interested").length,
    responseRate: rows.length ? replied.length / rows.length : null,
    medianReplyHours: hours.length >= 3 ? Math.round(median(hours) ?? 0) : null,
    siteResponseRate: site && site.sent ? site.replied / site.sent : null,
  };
}

/** Why people said no, as totals. Never tied to a name. */
export async function declineReasons(
  db: Db,
  companyId: string,
  jobId?: string,
): Promise<{ reason: DeclineReason; count: number }[]> {
  if (!UUID.test(companyId) || (jobId !== undefined && !UUID.test(jobId))) return [];
  const rows = await db
    .select({ reason: jobInvites.declineReason, n: sql<number>`count(*)::int` })
    .from(jobInvites)
    .where(
      and(
        eq(jobInvites.companyId, companyId),
        jobId ? eq(jobInvites.jobId, jobId) : undefined,
        eq(jobInvites.response, "not_interested"),
        sql`${jobInvites.declineReason} is not null`,
      ),
    )
    .groupBy(jobInvites.declineReason);
  return rows
    .flatMap((r) =>
      r.reason && (DECLINE_REASONS as readonly string[]).includes(r.reason)
        ? [{ reason: r.reason as DeclineReason, count: r.n }]
        : [],
    )
    .sort(
      (a, b) =>
        b.count - a.count || DECLINE_REASONS.indexOf(a.reason) - DECLINE_REASONS.indexOf(b.reason),
    );
}

// --- Sharing contact details ------------------------------------------------------------------

export type ShareResult =
  | {
      ok: true;
      shared: boolean;
      companyId: string;
      jobId: string;
      jobTitle: string;
      invitedBy: string | null;
    }
  | { ok: false; message: string };

/**
 * The candidate shares their email address with the employer (or stops sharing it). Only once
 * they've said they're interested, so it's always their own next step.
 */
export async function setContactShared(
  db: Db,
  userId: string,
  inviteId: string,
  share: boolean,
  now = new Date(),
): Promise<ShareResult> {
  if (!UUID.test(inviteId)) return { ok: false, message: "That invitation wasn’t found." };
  const [invite] = await db
    .select({
      response: jobInvites.response,
      companyId: jobInvites.companyId,
      jobId: jobInvites.jobId,
      invitedBy: jobInvites.invitedBy,
      jobTitle: jobs.title,
    })
    .from(jobInvites)
    .innerJoin(jobs, eq(jobs.id, jobInvites.jobId))
    .where(and(eq(jobInvites.id, inviteId), eq(jobInvites.userId, userId)));
  if (!invite) return { ok: false, message: "That invitation wasn’t found." };
  if (share && invite.response !== "interested")
    return { ok: false, message: "Say you’re interested first." };
  await db
    .update(jobInvites)
    .set({ contactSharedAt: share ? now : null })
    .where(eq(jobInvites.id, inviteId));
  return {
    ok: true,
    shared: share,
    companyId: invite.companyId,
    jobId: invite.jobId,
    jobTitle: invite.jobTitle,
    invitedBy: invite.invitedBy,
  };
}
