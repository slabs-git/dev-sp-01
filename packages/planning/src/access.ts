/**
 * Who may do what on the planning side. Owners do everything. Hiring managers see and act on the
 * teams they manage; finance (FP&A), planners (WFM) and recruiters see every team, each acting on
 * their own step of a need.
 */
import { companyMembers, teamManagers, type Db } from "@samepath/db";
import type { TeamRole } from "@samepath/employers";
import { and, eq } from "drizzle-orm";

const UUID = /^[0-9a-f-]{36}$/i;
export const isUuid = (s: string): boolean => UUID.test(s);

export interface PlanningAccess {
  userId: string;
  companyId: string;
  role: TeamRole;
  /** Teams this person manages. */
  managed: Set<string>;
}

export async function planningAccess(
  db: Db,
  userId: string,
  companyId: string,
): Promise<PlanningAccess | null> {
  if (!isUuid(userId) || !isUuid(companyId)) return null;
  const [member] = await db
    .select({ role: companyMembers.role })
    .from(companyMembers)
    .where(and(eq(companyMembers.companyId, companyId), eq(companyMembers.userId, userId)));
  if (!member) return null;
  const rows = await db
    .select({ teamId: teamManagers.teamId })
    .from(teamManagers)
    .where(and(eq(teamManagers.userId, userId), eq(teamManagers.companyId, companyId)));
  return { userId, companyId, role: member.role, managed: new Set(rows.map((r) => r.teamId)) };
}

const is = (a: PlanningAccess, ...roles: TeamRole[]) =>
  a.role === "owner" || roles.includes(a.role);

/** Everyone but a hiring manager sees every team's needs. */
export const seesAllTeams = (a: PlanningAccess): boolean => a.role !== "hiring_manager";
export const seesTeam = (a: PlanningAccess, teamId: string): boolean =>
  seesAllTeams(a) || a.managed.has(teamId);

export const can = {
  /** Set up teams, cost centers and their managers. */
  manageTeams: (a: PlanningAccess) => is(a, "recruiter"),
  /** State a need for a team: its manager, or someone running hiring on their behalf. */
  createNeed: (a: PlanningAccess, teamId: string) => is(a, "recruiter") || a.managed.has(teamId),
  /** Confirm, adjust or withdraw a need: the team's manager. */
  confirm: (a: PlanningAccess, teamId: string) => a.role === "owner" || a.managed.has(teamId),
  edit: (a: PlanningAccess, teamId: string) =>
    a.role === "owner" || a.managed.has(teamId) || a.role === "planner",
  fund: (a: PlanningAccess) => is(a, "finance"),
  vet: (a: PlanningAccess) => is(a, "recruiter"),
  publish: (a: PlanningAccess) => is(a, "recruiter"),
  forecast: (a: PlanningAccess) => is(a, "planner"),
  budget: (a: PlanningAccess) => is(a, "finance"),
  analytics: (a: PlanningAccess) => is(a, "finance", "planner", "recruiter"),
};
