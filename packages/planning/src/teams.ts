/**
 * Teams: the org units that own work, a budget and hiring needs. A team's managers state and
 * confirm its needs.
 */
import { companyMembers, staffingNeeds, teamManagers, teams, users, type Db } from "@samepath/db";
import { and, asc, eq, inArray, notInArray, sql } from "drizzle-orm";
import { z } from "zod";
import { isUuid } from "./access.js";

export const TeamInput = z.object({
  name: z.string().trim().min(2, "Give the team a name.").max(80),
  costCenter: z.string().trim().max(40).optional().default(""),
  location: z.string().trim().max(80).optional().default(""),
  headcount: z.coerce
    .number({ error: "Headcount is a number of people." })
    .min(0, "Headcount can’t be negative.")
    .max(100_000),
});
export type TeamInput = z.input<typeof TeamInput>;

export interface Team {
  id: string;
  name: string;
  costCenter: string | null;
  location: string | null;
  headcount: number;
  managers: { userId: string; name: string }[];
  /** Needs not yet filled or withdrawn. */
  openNeeds: number;
}

export type TeamResult = { ok: true; id: string } | { ok: false; field: string; message: string };

const shown = (name: string | null, email: string) => name?.trim() || email.split("@")[0] || email;

export async function listTeams(db: Db, companyId: string): Promise<Team[]> {
  if (!isUuid(companyId)) return [];
  const rows = await db
    .select()
    .from(teams)
    .where(eq(teams.companyId, companyId))
    .orderBy(asc(sql`lower(${teams.name})`));
  if (!rows.length) return [];
  const ids = rows.map((r) => r.id);
  const [mgrs, open] = await Promise.all([
    db
      .select({
        teamId: teamManagers.teamId,
        userId: users.id,
        name: users.name,
        email: users.email,
      })
      .from(teamManagers)
      .innerJoin(users, eq(users.id, teamManagers.userId))
      .where(inArray(teamManagers.teamId, ids)),
    db
      .select({ teamId: staffingNeeds.teamId, n: sql<number>`count(*)::int` })
      .from(staffingNeeds)
      .where(
        and(
          inArray(staffingNeeds.teamId, ids),
          notInArray(staffingNeeds.status, ["filled", "withdrawn"]),
        ),
      )
      .groupBy(staffingNeeds.teamId),
  ]);
  const openBy = new Map(open.map((o) => [o.teamId, o.n]));
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    costCenter: r.costCenter,
    location: r.location,
    headcount: r.headcount,
    managers: mgrs
      .filter((m) => m.teamId === r.id)
      .map((m) => ({ userId: m.userId, name: shown(m.name, m.email) })),
    openNeeds: openBy.get(r.id) ?? 0,
  }));
}

export async function getTeam(db: Db, companyId: string, teamId: string) {
  if (!isUuid(teamId)) return null;
  const [row] = await db
    .select()
    .from(teams)
    .where(and(eq(teams.id, teamId), eq(teams.companyId, companyId)));
  return row ?? null;
}

const nameTaken = async (db: Db, companyId: string, name: string, except?: string) => {
  const rows = await db
    .select({ id: teams.id })
    .from(teams)
    .where(and(eq(teams.companyId, companyId), sql`lower(${teams.name}) = lower(${name})`));
  return rows.some((r) => r.id !== except);
};

export async function saveTeam(
  db: Db,
  companyId: string,
  input: TeamInput,
  teamId?: string,
): Promise<TeamResult> {
  const parsed = TeamInput.safeParse(input);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return {
      ok: false,
      field: String(issue?.path[0] ?? "name"),
      message: issue?.message ?? "Check the team",
    };
  }
  const p = parsed.data;
  if (await nameTaken(db, companyId, p.name, teamId))
    return { ok: false, field: "name", message: "There’s already a team with that name." };
  const values = {
    name: p.name,
    costCenter: p.costCenter || null,
    location: p.location || null,
    headcount: p.headcount,
  };
  if (teamId) {
    const rows = await db
      .update(teams)
      .set(values)
      .where(and(eq(teams.id, teamId), eq(teams.companyId, companyId)))
      .returning({ id: teams.id });
    const row = rows[0];
    return row
      ? { ok: true, id: row.id }
      : { ok: false, field: "name", message: "Team not found." };
  }
  const [row] = await db
    .insert(teams)
    .values({ companyId, ...values })
    .returning({ id: teams.id });
  if (!row) throw new Error("team insert returned nothing");
  return { ok: true, id: row.id };
}

/** Teams with needs on record are kept, so history and analytics stay whole. */
export async function deleteTeam(db: Db, companyId: string, teamId: string): Promise<boolean> {
  if (!isUuid(teamId)) return false;
  const [used] = await db
    .select({ id: staffingNeeds.id })
    .from(staffingNeeds)
    .where(eq(staffingNeeds.teamId, teamId))
    .limit(1);
  if (used) return false;
  const rows = await db
    .delete(teams)
    .where(and(eq(teams.id, teamId), eq(teams.companyId, companyId)))
    .returning({ id: teams.id });
  return rows.length > 0;
}

/** Make a teammate a manager of a team. They must already be on the company's team. */
export async function addTeamManager(
  db: Db,
  companyId: string,
  teamId: string,
  userId: string,
): Promise<boolean> {
  if (!isUuid(userId) || !(await getTeam(db, companyId, teamId))) return false;
  const [member] = await db
    .select({ userId: companyMembers.userId })
    .from(companyMembers)
    .where(and(eq(companyMembers.companyId, companyId), eq(companyMembers.userId, userId)));
  if (!member) return false;
  await db.insert(teamManagers).values({ teamId, userId, companyId }).onConflictDoNothing();
  return true;
}

export async function removeTeamManager(
  db: Db,
  companyId: string,
  teamId: string,
  userId: string,
): Promise<boolean> {
  if (!isUuid(userId) || !isUuid(teamId)) return false;
  const rows = await db
    .delete(teamManagers)
    .where(
      and(
        eq(teamManagers.companyId, companyId),
        eq(teamManagers.teamId, teamId),
        eq(teamManagers.userId, userId),
      ),
    )
    .returning({ userId: teamManagers.userId });
  return rows.length > 0;
}

/** Managers of a team, for notifications. */
export async function teamManagerIds(db: Db, teamId: string): Promise<string[]> {
  const rows = await db
    .select({ userId: teamManagers.userId })
    .from(teamManagers)
    .where(eq(teamManagers.teamId, teamId));
  return rows.map((r) => r.userId);
}
