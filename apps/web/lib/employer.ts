import "server-only";
import { membershipsFor, type Membership } from "@samepath/employers";
import { redirect } from "next/navigation";
import { db } from "./db";
import { requireUserId } from "./session";

/**
 * The company the signed-in user is managing: the one named in ?company= if they're a member,
 * else their first. No memberships: off to claim one.
 */
export async function requireMembership(
  companyParam: string | undefined,
  next: string,
): Promise<{ userId: string; membership: Membership; all: Membership[] }> {
  const userId = await requireUserId(next);
  const all = await membershipsFor(db(), userId);
  if (!all.length) redirect("/employers/claim");
  const membership = all.find((m) => m.companyId === companyParam) ?? all[0]!;
  return { userId, membership, all };
}
