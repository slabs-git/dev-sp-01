import "server-only";
import {
  billingMode,
  customerFor,
  fakeToken,
  featuresOf,
  hasFeature,
  markRefunded,
  paidPaymentFor,
  planFor,
  PLANS,
  promotionPrice,
  releasePaidPromotion,
  setPaymentCheckout,
  startPayment,
  stripeCheckout,
  stripePortal,
  stripeRefund,
  syncKeyPlans,
  teamUserIds,
  type CheckoutRequest,
  type EventHooks,
  type Feature,
  type Owner,
  type PlanKey,
} from "@samepath/billing";
import { randomUUID } from "node:crypto";
import { redirect } from "next/navigation";
import { db } from "./db";
import { siteUrl } from "./urls";

/** "stripe", "fake" (tests and demos) or "off" (nothing for sale, every feature open). */
export const mode = () => billingMode();
export const billingOn = () => mode() !== "off";

const fakeSecret = () => {
  const s = process.env.AUTH_SECRET;
  if (!s) throw new Error("AUTH_SECRET must be set for fake billing");
  return s;
};

/** Does this company have a paid feature? Always yes while billing is off. */
export async function companyHas(companyId: string, feature: Feature): Promise<boolean> {
  if (!billingOn()) return true;
  return hasFeature(db(), { ownerType: "company", ownerId: companyId }, feature);
}

export async function userHas(userId: string, feature: Feature): Promise<boolean> {
  if (!billingOn()) return true;
  return hasFeature(db(), { ownerType: "user", ownerId: userId }, feature);
}

export async function companyFeatures(companyId: string): Promise<Set<Feature>> {
  if (!billingOn()) return new Set(Object.values(PLANS).flatMap((p) => p.features));
  return featuresOf(db(), { ownerType: "company", ownerId: companyId });
}

/** Off to the upgrade page unless the company has the feature. */
export async function requireCompanyFeature(companyId: string, feature: Feature, back: string) {
  if (await companyHas(companyId, feature)) return;
  redirect(
    `/employers/billing?company=${companyId}&feature=${feature}&back=${encodeURIComponent(back)}`,
  );
}

const pathOf = (url: string) => {
  const u = new URL(url, "http://local");
  return `${u.pathname}${u.search}${u.hash}`;
};

/** Where a checkout goes: Stripe's hosted page, or our own fake completion route. */
async function checkout(req: CheckoutRequest): Promise<string> {
  if (mode() === "stripe") {
    const s = await stripeCheckout(process.env.STRIPE_SECRET_KEY ?? "", req);
    if (req.tags.paymentId) await setPaymentCheckout(db(), req.tags.paymentId, s.id);
    return s.url;
  }
  const id = `fake_${randomUUID()}`;
  if (req.tags.paymentId) await setPaymentCheckout(db(), req.tags.paymentId, id);
  const token = fakeToken(
    {
      id,
      mode: req.mode,
      tags: req.tags,
      amountCents: req.amountCents,
      trialDays: req.trialDays ?? 0,
      // Kept as a path, so the fake works on whatever host and port the site runs on.
      successUrl: pathOf(req.successUrl),
    },
    fakeSecret(),
  );
  return `/billing/checkout?token=${encodeURIComponent(token)}`;
}

/** Start buying a plan for a person or a company; returns the checkout URL. */
export async function planCheckoutUrl(
  plan: PlanKey,
  owner: Owner,
  email: string | null,
  successPath: string,
  cancelPath: string,
): Promise<string> {
  const p = PLANS[plan];
  return checkout({
    mode: "subscription",
    tags: { ...owner, plan },
    name: `Samepath ${p.label}`,
    amountCents: p.monthlyCents,
    trialDays: p.trialDays,
    customerId: await customerFor(db(), owner),
    email,
    successUrl: `${siteUrl()}${successPath}`,
    cancelUrl: `${siteUrl()}${cancelPath}`,
  });
}

/** Start paying for a promotion that's waiting for payment; returns the checkout URL. */
export async function promotionCheckoutUrl(
  companyId: string,
  promotion: { id: string; days: number; headline: string },
  email: string | null,
): Promise<string> {
  const amountCents = promotionPrice(promotion.days);
  const paymentId = await startPayment(db(), {
    ownerType: "company",
    ownerId: companyId,
    item: "promotion",
    itemId: promotion.id,
    amountCents,
  });
  const back = `/employers/promote?company=${companyId}`;
  return checkout({
    mode: "payment",
    tags: { ownerType: "company", ownerId: companyId, paymentId },
    name: `Home page promotion, ${String(promotion.days)} days: ${promotion.headline}`,
    amountCents,
    customerId: await customerFor(db(), { ownerType: "company", ownerId: companyId }),
    email,
    successUrl: `${siteUrl()}${back}&done=paid`,
    cancelUrl: `${siteUrl()}${back}&done=unpaid`,
  });
}

/** Stripe's billing portal for an owner, or null when there's nothing to manage there. */
export async function portalUrl(owner: Owner, returnPath: string): Promise<string | null> {
  if (mode() !== "stripe") return null;
  const customer = await customerFor(db(), owner);
  if (!customer) return null;
  return stripePortal(process.env.STRIPE_SECRET_KEY ?? "", customer, `${siteUrl()}${returnPath}`);
}

/** Refund a promotion we turned down. True when there was a payment and it's now refunded. */
export async function refundPromotion(promotionId: string): Promise<boolean> {
  const paid = await paidPaymentFor(db(), "promotion", promotionId);
  if (!paid) return false;
  if (mode() === "stripe" && paid.paymentRef) {
    await stripeRefund(process.env.STRIPE_SECRET_KEY ?? "", paid.paymentRef);
  }
  await markRefunded(db(), paid.id);
  return true;
}

/** What a paid event changes on the site. Shared by the Stripe webhook and the fake. */
export const hooks: EventHooks = {
  async onPaid(p) {
    if (p.item === "promotion") await releasePaidPromotion(db(), p.itemId);
  },
  async onPlansChanged(owner) {
    const users =
      owner.ownerType === "user" ? [owner.ownerId] : await teamUserIds(db(), owner.ownerId);
    for (const u of users) await syncKeyPlans(db(), u);
  },
};

export { planFor, PLANS };
