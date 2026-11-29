import "server-only";
import {
  canManage,
  jobAccess,
  membershipsFor,
  type JobAccess,
  type Membership,
} from "@samepath/employers";
import { notFound, redirect } from "next/navigation";
import { db } from "./db";
import { requireUserId } from "./session";

/**
 * The company the signed-in user is working with: the one named in ?company= if they're on its
 * team, else their first. No memberships: off to claim one.
 */
export async function requireMembership(
  companyParam: string | undefined,
  next: string,
): Promise<{ userId: string; membership: Membership; all: Membership[]; manages: boolean }> {
  const userId = await requireUserId(next);
  const all = await membershipsFor(db(), userId);
  if (!all.length) redirect("/employers/claim");
  const membership = all.find((m) => m.companyId === companyParam) ?? all[0]!;
  return { userId, membership, all, manages: canManage(membership.role) };
}

/** Pages only owners and recruiters use (posting, promoting, the team). Others go to the dashboard. */
export async function requireManager(companyParam: string | undefined, next: string) {
  const ctx = await requireMembership(companyParam, next);
  if (!ctx.manages) redirect(`/employers/dashboard?company=${ctx.membership.companyId}`);
  return ctx;
}

/**
 * One role's pages. Owners and recruiters run every role; a hiring manager reviews the ones
 * they've been added to. A role you can't see is a 404, never a hint that it exists.
 */
export async function requireJobAccess(
  companyParam: string | undefined,
  jobId: string,
  next: string,
): Promise<{ userId: string; membership: Membership; access: JobAccess }> {
  const { userId, membership } = await requireMembership(companyParam, next);
  const access = await jobAccess(db(), userId, membership.companyId, jobId);
  if (!access) notFound();
  return { userId, membership, access };
}
