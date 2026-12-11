/**
 * The hiring team. Owners and recruiters manage everything for the company. A hiring manager is
 * added to specific roles and only sees those: the matches, the pipeline, and the team's notes,
 * where they leave a thumbs up or down and comments. They can't post, invite candidates or message.
 *
 * Teammates are invited by email, and the address must be on the company's own domain. That keeps
 * candidate details inside the verified employer.
 */
import { createHash, randomBytes } from "node:crypto";
import {
  companies,
  companyMembers,
  jobCollaborators,
  jobs,
  teamInvites,
  users,
  type Db,
} from "@samepath/db";
import { and, asc, eq, gt, inArray, isNull, sql } from "drizzle-orm";
import { domainBelongsTo, emailDomain } from "./claims.js";

const UUID = /^[0-9a-f-]{36}$/i;
const DAY = 86_400_000;
export const TEAM_INVITE_DAYS = 14;

export type TeamRole = "owner" | "recruiter" | "hiring_manager" | "finance" | "planner";
export const TEAM_ROLE_LABEL: Record<TeamRole, string> = {
  owner: "Owner",
  recruiter: "Recruiter",
  hiring_manager: "Hiring manager",
  finance: "Finance (FP&A)",
  planner: "Workforce planner",
};
/** Roles a teammate can be invited as. */
export const INVITE_ROLES = ["hiring_manager", "recruiter", "finance", "planner"] as const;
export type InviteRole = (typeof INVITE_ROLES)[number];
const isInviteRole = (r: string): r is InviteRole =>
  (INVITE_ROLES as readonly string[]).includes(r);

/** Owners and recruiters run hiring; hiring managers review. */
export const canManage = (role: TeamRole | null | undefined): boolean =>
  role === "owner" || role === "recruiter";

const hash = (token: string) => createHash("sha256").update(token).digest("hex");

export async function teamRole(
  db: Db,
  userId: string,
  companyId: string,
): Promise<TeamRole | null> {
  if (!UUID.test(companyId) || !UUID.test(userId)) return null;
  const [row] = await db
    .select({ role: companyMembers.role })
    .from(companyMembers)
    .where(and(eq(companyMembers.companyId, companyId), eq(companyMembers.userId, userId)));
  return row?.role ?? null;
}

/** What someone may do on one of the company's roles: run it, review it, or nothing. */
export type JobAccess = "manage" | "review";

export async function jobAccess(
  db: Db,
  userId: string,
  companyId: string,
  jobId: string,
): Promise<JobAccess | null> {
  if (!UUID.test(jobId)) return null;
  const role = await teamRole(db, userId, companyId);
  if (!role) return null;
  const [job] = await db
    .select({ id: jobs.id })
    .from(jobs)
    .where(and(eq(jobs.id, jobId), eq(jobs.companyId, companyId)));
  if (!job) return null;
  if (canManage(role)) return "manage";
  const [seat] = await db
    .select({ jobId: jobCollaborators.jobId })
    .from(jobCollaborators)
    .where(and(eq(jobCollaborators.jobId, jobId), eq(jobCollaborators.userId, userId)));
  return seat ? "review" : null;
}

/** The roles a hiring manager has been added to. */
export async function collaboratorJobIds(
  db: Db,
  userId: string,
  companyId: string,
): Promise<Set<string>> {
  const rows = await db
    .select({ jobId: jobCollaborators.jobId })
    .from(jobCollaborators)
    .where(and(eq(jobCollaborators.userId, userId), eq(jobCollaborators.companyId, companyId)));
  return new Set(rows.map((r) => r.jobId));
}

export interface Teammate {
  userId: string;
  name: string | null;
  email: string;
  role: TeamRole;
  /** For hiring managers: the roles they're on. */
  jobs: { id: string; title: string }[];
}

export interface PendingInvite {
  id: string;
  email: string;
  role: TeamRole;
  jobs: { id: string; title: string }[];
  expiresAt: Date;
}

const titlesFor = async (db: Db, companyId: string, ids: string[]) => {
  const clean = [...new Set(ids)].filter((id) => UUID.test(id));
  if (!clean.length) return new Map<string, string>();
  const rows = await db
    .select({ id: jobs.id, title: jobs.title })
    .from(jobs)
    .where(and(eq(jobs.companyId, companyId), inArray(jobs.id, clean)));
  return new Map(rows.map((r) => [r.id, r.title]));
};

export async function teamFor(
  db: Db,
  companyId: string,
  now = new Date(),
): Promise<{ members: Teammate[]; invites: PendingInvite[] }> {
  if (!UUID.test(companyId)) return { members: [], invites: [] };
  const people = await db
    .select({
      userId: users.id,
      name: users.name,
      email: users.email,
      role: companyMembers.role,
    })
    .from(companyMembers)
    .innerJoin(users, eq(users.id, companyMembers.userId))
    .where(and(eq(companyMembers.companyId, companyId), isNull(users.deletedAt)))
    .orderBy(asc(companyMembers.verifiedAt));
  const seats = await db
    .select({ userId: jobCollaborators.userId, id: jobs.id, title: jobs.title })
    .from(jobCollaborators)
    .innerJoin(jobs, eq(jobs.id, jobCollaborators.jobId))
    .where(eq(jobCollaborators.companyId, companyId))
    .orderBy(asc(jobs.title));
  const pending = await db
    .select()
    .from(teamInvites)
    .where(
      and(
        eq(teamInvites.companyId, companyId),
        isNull(teamInvites.acceptedAt),
        gt(teamInvites.expiresAt, now),
      ),
    )
    .orderBy(asc(teamInvites.createdAt));
  const titles = await titlesFor(
    db,
    companyId,
    pending.flatMap((p) => p.jobIds),
  );
  const order: TeamRole[] = ["owner", "recruiter", "hiring_manager"];
  return {
    members: people
      .map((p) => ({
        ...p,
        jobs:
          p.role === "hiring_manager"
            ? seats.filter((s) => s.userId === p.userId).map((s) => ({ id: s.id, title: s.title }))
            : [],
      }))
      .sort((a, b) => order.indexOf(a.role) - order.indexOf(b.role)),
    invites: pending.map((p) => ({
      id: p.id,
      email: p.email,
      role: p.role,
      jobs: p.jobIds.flatMap((id) => {
        const title = titles.get(id);
        return title ? [{ id, title }] : [];
      }),
      expiresAt: p.expiresAt,
    })),
  };
}

/** Who's on a role: everyone who manages the company's hiring, plus its hiring managers. */
export async function jobTeam(
  db: Db,
  companyId: string,
  jobId: string,
): Promise<{ userId: string; name: string | null; email: string; role: TeamRole }[]> {
  if (!UUID.test(companyId) || !UUID.test(jobId)) return [];
  const rows = await db
    .select({
      userId: users.id,
      name: users.name,
      email: users.email,
      role: companyMembers.role,
      seat: jobCollaborators.jobId,
    })
    .from(companyMembers)
    .innerJoin(users, eq(users.id, companyMembers.userId))
    .leftJoin(
      jobCollaborators,
      and(eq(jobCollaborators.userId, users.id), eq(jobCollaborators.jobId, jobId)),
    )
    .where(and(eq(companyMembers.companyId, companyId), isNull(users.deletedAt)))
    .orderBy(asc(companyMembers.verifiedAt));
  return rows
    .filter((r) => canManage(r.role) || r.seat)
    .map(({ userId, name, email, role }) => ({ userId, name, email, role }));
}

export type TeamInviteResult =
  | {
      ok: true;
      /** "invited": email them the link. "added": they were already on the team. */
      outcome: "invited" | "added";
      email: string;
      token: string | null;
      userId: string | null;
      companyName: string;
      role: InviteRole;
      jobTitles: string[];
    }
  | { ok: false; field: "email" | "role" | "jobs"; message: string };

/**
 * Invite a teammate. Someone already on the team is simply added to the roles named; anyone else
 * gets an emailed link that's good for two weeks.
 */
export async function inviteTeammate(
  db: Db,
  input: {
    companyId: string;
    invitedBy: string;
    email: string;
    role: string;
    jobIds: string[];
  },
  now = new Date(),
): Promise<TeamInviteResult> {
  const email = input.email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254)
    return { ok: false, field: "email", message: "Enter their work email address." };
  const role = input.role;
  if (!isInviteRole(role))
    return { ok: false, field: "role", message: "Choose what they can do on the team." };
  const [company] = await db
    .select({ name: companies.name, domain: companies.domain })
    .from(companies)
    .where(eq(companies.id, input.companyId));
  if (!company) return { ok: false, field: "email", message: "That company wasn’t found." };
  const domain = emailDomain(email);
  if (!domain || !domainBelongsTo(domain, company.domain))
    return {
      ok: false,
      field: "email",
      message: `Teammates need an address at ${company.domain}, so candidate details stay inside ${company.name}.`,
    };
  const titles = await titlesFor(db, input.companyId, input.jobIds);
  const jobIds = [...titles.keys()];
  if (role === "hiring_manager" && !jobIds.length)
    return { ok: false, field: "jobs", message: "Choose at least one role for them to review." };

  const [existing] = await db
    .select({ userId: users.id, role: companyMembers.role })
    .from(users)
    .innerJoin(
      companyMembers,
      and(eq(companyMembers.userId, users.id), eq(companyMembers.companyId, input.companyId)),
    )
    .where(and(sql`lower(${users.email}) = ${email}`, isNull(users.deletedAt)));
  if (existing) {
    if (canManage(existing.role))
      return {
        ok: false,
        field: "email",
        message: "They’re already on the team and can see every role.",
      };
    if (role !== "hiring_manager") {
      await db
        .update(companyMembers)
        .set({ role })
        .where(
          and(
            eq(companyMembers.companyId, input.companyId),
            eq(companyMembers.userId, existing.userId),
          ),
        );
    } else {
      await db
        .insert(jobCollaborators)
        .values(
          jobIds.map((jobId) => ({
            jobId,
            userId: existing.userId,
            companyId: input.companyId,
            addedBy: input.invitedBy,
          })),
        )
        .onConflictDoNothing();
    }
    return {
      ok: true,
      outcome: "added",
      email,
      token: null,
      userId: existing.userId,
      companyName: company.name,
      role,
      jobTitles: [...titles.values()],
    };
  }

  // One live invitation per address: a new one replaces the old.
  await db
    .delete(teamInvites)
    .where(
      and(
        eq(teamInvites.companyId, input.companyId),
        eq(teamInvites.email, email),
        isNull(teamInvites.acceptedAt),
      ),
    );
  const token = randomBytes(32).toString("base64url");
  await db.insert(teamInvites).values({
    companyId: input.companyId,
    email,
    role,
    jobIds: role === "hiring_manager" ? jobIds : [],
    tokenHash: hash(token),
    invitedBy: input.invitedBy,
    expiresAt: new Date(now.getTime() + TEAM_INVITE_DAYS * DAY),
  });
  return {
    ok: true,
    outcome: "invited",
    email,
    token,
    userId: null,
    companyName: company.name,
    role,
    jobTitles: role === "hiring_manager" ? [...titles.values()] : [],
  };
}

export interface TeamInvite {
  id: string;
  companyId: string;
  companyName: string;
  email: string;
  role: TeamRole;
  jobs: { id: string; title: string }[];
  inviterName: string | null;
  state: "open" | "accepted" | "expired";
}

export async function getTeamInvite(
  db: Db,
  token: string,
  now = new Date(),
): Promise<TeamInvite | null> {
  if (!/^[A-Za-z0-9_-]{20,100}$/.test(token)) return null;
  const [row] = await db
    .select({
      invite: teamInvites,
      companyName: companies.name,
      inviterName: users.name,
    })
    .from(teamInvites)
    .innerJoin(companies, eq(companies.id, teamInvites.companyId))
    .leftJoin(users, eq(users.id, teamInvites.invitedBy))
    .where(eq(teamInvites.tokenHash, hash(token)));
  if (!row) return null;
  const titles = await titlesFor(db, row.invite.companyId, row.invite.jobIds);
  return {
    id: row.invite.id,
    companyId: row.invite.companyId,
    companyName: row.companyName,
    email: row.invite.email,
    role: row.invite.role,
    jobs: [...titles].map(([id, title]) => ({ id, title })),
    inviterName: row.inviterName,
    state: row.invite.acceptedAt ? "accepted" : row.invite.expiresAt <= now ? "expired" : "open",
  };
}

export type AcceptResult =
  | { ok: true; companyId: string; jobId: string | null }
  | { ok: false; reason: "not_found" | "expired" | "wrong_email" | "unverified" };

/** Join the team. The signed-in address must be the one that was invited. */
export async function acceptTeamInvite(
  db: Db,
  token: string,
  user: { id: string; email: string; emailVerified: Date | null },
  now = new Date(),
): Promise<AcceptResult> {
  const invite = await getTeamInvite(db, token, now);
  if (!invite) return { ok: false, reason: "not_found" };
  if (invite.state === "expired") return { ok: false, reason: "expired" };
  if (!user.emailVerified) return { ok: false, reason: "unverified" };
  if (user.email.trim().toLowerCase() !== invite.email) return { ok: false, reason: "wrong_email" };
  const role = invite.role === "owner" ? "recruiter" : invite.role;
  await db
    .insert(companyMembers)
    .values({ companyId: invite.companyId, userId: user.id, role })
    .onConflictDoNothing();
  if (invite.jobs.length) {
    await db
      .insert(jobCollaborators)
      .values(
        invite.jobs.map((j) => ({ jobId: j.id, userId: user.id, companyId: invite.companyId })),
      )
      .onConflictDoNothing();
  }
  await db.update(teamInvites).set({ acceptedAt: now }).where(eq(teamInvites.id, invite.id));
  return { ok: true, companyId: invite.companyId, jobId: invite.jobs[0]?.id ?? null };
}

export async function revokeTeamInvite(db: Db, companyId: string, id: string): Promise<boolean> {
  if (!UUID.test(id)) return false;
  const rows = await db
    .delete(teamInvites)
    .where(
      and(
        eq(teamInvites.id, id),
        eq(teamInvites.companyId, companyId),
        isNull(teamInvites.acceptedAt),
      ),
    )
    .returning({ id: teamInvites.id });
  return rows.length > 0;
}

/** Take a hiring manager off one role. With no roles left they keep their seat but see nothing. */
export async function removeCollaborator(
  db: Db,
  companyId: string,
  jobId: string,
  userId: string,
): Promise<boolean> {
  if (!UUID.test(jobId) || !UUID.test(userId)) return false;
  const rows = await db
    .delete(jobCollaborators)
    .where(
      and(
        eq(jobCollaborators.companyId, companyId),
        eq(jobCollaborators.jobId, jobId),
        eq(jobCollaborators.userId, userId),
      ),
    )
    .returning({ jobId: jobCollaborators.jobId });
  return rows.length > 0;
}

export type RemoveResult = { ok: true } | { ok: false; message: string };

/**
 * Remove someone from the team. Owners can remove anyone but another owner; recruiters can remove
 * hiring managers. Nobody removes themselves here, so a company is never left without an owner.
 */
export async function removeTeammate(
  db: Db,
  input: { companyId: string; actorId: string; userId: string },
): Promise<RemoveResult> {
  if (input.actorId === input.userId)
    return { ok: false, message: "You can’t remove yourself from the team." };
  const actor = await teamRole(db, input.actorId, input.companyId);
  const target = await teamRole(db, input.userId, input.companyId);
  if (!target) return { ok: false, message: "They’re not on the team." };
  const allowed =
    (actor === "owner" && target !== "owner") ||
    (actor === "recruiter" && target === "hiring_manager");
  if (!allowed) return { ok: false, message: "Only an owner can remove that teammate." };
  await db
    .delete(jobCollaborators)
    .where(
      and(
        eq(jobCollaborators.companyId, input.companyId),
        eq(jobCollaborators.userId, input.userId),
      ),
    );
  await db
    .delete(companyMembers)
    .where(
      and(eq(companyMembers.companyId, input.companyId), eq(companyMembers.userId, input.userId)),
    );
  return { ok: true };
}
