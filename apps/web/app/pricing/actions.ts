"use server";

import { isPlanKey, PLANS, type Owner } from "@samepath/billing";
import { canManage, teamRole } from "@samepath/employers";
import { redirect } from "next/navigation";
import { billingOn, planCheckoutUrl, portalUrl } from "@/lib/billing";
import { db } from "@/lib/db";
import { currentUser, requireUserId } from "@/lib/session";

const text = (f: FormData, k: string) => {
  const v = f.get(k);
  return typeof v === "string" ? v : "";
};

/** Who a purchase is for: the signed-in person, or a company they can manage. */
async function ownerFor(kind: "user" | "company", companyId: string, next: string) {
  const userId = await requireUserId(next);
  if (kind === "user") return { userId, owner: { ownerType: "user", ownerId: userId } as Owner };
  const role = await teamRole(db(), userId, companyId);
  if (!role) redirect("/employers/claim");
  if (!canManage(role)) redirect(`/employers/billing?company=${companyId}&error=owner`);
  return { userId, owner: { ownerType: "company", ownerId: companyId } as Owner };
}

/** Start checkout for a plan. Company plans come from the employer billing page. */
export async function buyPlanAction(formData: FormData) {
  const plan = text(formData, "plan");
  if (!isPlanKey(plan) || !billingOn()) redirect("/pricing");
  const p = PLANS[plan];
  const companyId = text(formData, "companyId");
  const back =
    p.owner === "company" ? `/employers/billing?company=${companyId}` : "/account#billing";
  const { owner } = await ownerFor(p.owner, companyId, back);
  const me = await currentUser();
  const sep = back.includes("?") ? "&" : "?";
  const url = await planCheckoutUrl(
    plan,
    owner,
    me?.email ?? null,
    p.owner === "company" ? `${back}${sep}done=${plan}` : `/account?done=${plan}#billing`,
    back,
  );
  redirect(url);
}

/** Open Stripe's billing portal to change card, switch plan or cancel. */
export async function manageBillingAction(formData: FormData) {
  const companyId = text(formData, "companyId");
  const kind = companyId ? "company" : "user";
  const back = kind === "company" ? `/employers/billing?company=${companyId}` : "/account#billing";
  const { owner } = await ownerFor(kind, companyId, back);
  const url = await portalUrl(owner, back);
  redirect(url ?? back);
}
