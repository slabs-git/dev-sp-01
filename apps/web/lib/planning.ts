import "server-only";
import { planningAccess, type PlanningAccess } from "@samepath/planning";
import { redirect } from "next/navigation";
import { db } from "./db";
import { requireCompanyFeature } from "./billing";
import { requireMembership } from "./employer";

/** The planning side of a company the signed-in user is on: who they are and what they may do. */
export async function requirePlanning(companyParam: string | undefined, next: string) {
  const ctx = await requireMembership(companyParam, next);
  const access = await planningAccess(db(), ctx.userId, ctx.membership.companyId);
  if (!access) redirect("/employers/claim");
  await requireCompanyFeature(ctx.membership.companyId, "planning", next);
  return { ...ctx, access };
}

/** For pages one role owns (budget for finance, forecasts for planners): others go to needs. */
export async function requirePlanningRole(
  companyParam: string | undefined,
  next: string,
  allowed: (a: PlanningAccess) => boolean,
) {
  const ctx = await requirePlanning(companyParam, next);
  if (!allowed(ctx.access)) redirect(`/employers/needs?company=${ctx.membership.companyId}`);
  return ctx;
}
