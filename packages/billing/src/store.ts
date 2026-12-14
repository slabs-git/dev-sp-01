/**
 * Who has paid for what. Subscriptions and payments are written only from provider events
 * (Stripe webhooks, or the fake checkout), never from a page, so a plan is only ever granted for
 * money that arrived.
 */
import {
  apiKeys,
  billingCustomers,
  companyMembers,
  payments,
  promotions,
  subscriptions,
  tailoredResumes,
  type Db,
} from "@samepath/db";
import { and, eq, gte, inArray, isNull, ne, sql } from "drizzle-orm";
import {
  FREE_TAILORED_PER_MONTH,
  isPlanKey,
  PLANS,
  type Feature,
  type OwnerType,
  type PlanKey,
} from "./catalog.js";

const UUID = /^[0-9a-f-]{36}$/i;
/** Statuses that grant the plan. past_due keeps access while Stripe retries the card. */
export const LIVE_STATUSES = ["active", "trialing", "past_due"] as const;

export interface Owner {
  ownerType: OwnerType;
  ownerId: string;
}

export interface PlanStatus {
  plan: PlanKey;
  status: string;
  trialing: boolean;
  currentPeriodEnd: Date | null;
  cancelAtPeriodEnd: boolean;
}

/** The plans an owner has right now, best (dearest) first. */
export async function activePlans(db: Db, owner: Owner): Promise<PlanStatus[]> {
  if (!UUID.test(owner.ownerId)) return [];
  const rows = await db
    .select()
    .from(subscriptions)
    .where(
      and(
        eq(subscriptions.ownerType, owner.ownerType),
        eq(subscriptions.ownerId, owner.ownerId),
        inArray(subscriptions.status, [...LIVE_STATUSES]),
      ),
    );
  return rows
    .filter((r) => isPlanKey(r.plan))
    .map((r) => ({
      plan: r.plan as PlanKey,
      status: r.status,
      trialing: r.status === "trialing",
      currentPeriodEnd: r.currentPeriodEnd,
      cancelAtPeriodEnd: r.cancelAtPeriodEnd,
    }))
    .sort((a, b) => PLANS[b.plan].monthlyCents - PLANS[a.plan].monthlyCents);
}

export async function featuresOf(db: Db, owner: Owner): Promise<Set<Feature>> {
  const plans = await activePlans(db, owner);
  return new Set(plans.flatMap((p) => PLANS[p.plan].features));
}

export async function hasFeature(db: Db, owner: Owner, feature: Feature): Promise<boolean> {
  return (await featuresOf(db, owner)).has(feature);
}

// --- Customers ---------------------------------------------------------------------------------

export async function customerFor(db: Db, owner: Owner): Promise<string | null> {
  if (!UUID.test(owner.ownerId)) return null;
  const [row] = await db
    .select({ id: billingCustomers.customerId })
    .from(billingCustomers)
    .where(
      and(
        eq(billingCustomers.ownerType, owner.ownerType),
        eq(billingCustomers.ownerId, owner.ownerId),
      ),
    );
  return row?.id ?? null;
}

export async function saveCustomer(db: Db, owner: Owner, customerId: string): Promise<void> {
  await db
    .insert(billingCustomers)
    .values({ ...owner, customerId })
    .onConflictDoNothing();
}

// --- Subscriptions -----------------------------------------------------------------------------

export interface SubscriptionUpdate extends Owner {
  providerRef: string;
  plan: PlanKey;
  status: string;
  amountCents: number;
  currentPeriodEnd: Date | null;
  cancelAtPeriodEnd: boolean;
}

export async function upsertSubscription(db: Db, s: SubscriptionUpdate, now = new Date()) {
  const set = {
    status: s.status,
    amountCents: s.amountCents,
    currentPeriodEnd: s.currentPeriodEnd,
    cancelAtPeriodEnd: s.cancelAtPeriodEnd,
    updatedAt: now,
  };
  await db
    .insert(subscriptions)
    .values({ ...s, ...set })
    .onConflictDoUpdate({ target: subscriptions.providerRef, set });
}

// --- One-off payments --------------------------------------------------------------------------

export async function startPayment(
  db: Db,
  p: Owner & { item: string; itemId: string; amountCents: number },
): Promise<string> {
  const [row] = await db.insert(payments).values(p).returning({ id: payments.id });
  if (!row) throw new Error("payment insert returned nothing");
  return row.id;
}

export async function setPaymentCheckout(db: Db, id: string, checkoutRef: string) {
  await db.update(payments).set({ checkoutRef }).where(eq(payments.id, id));
}

/** open → paid, once. Returns the row when this call is the one that marked it. */
export async function markPaymentPaid(
  db: Db,
  id: string,
  paymentRef: string | null,
  now = new Date(),
) {
  if (!UUID.test(id)) return null;
  const [row] = await db
    .update(payments)
    .set({ status: "paid", paymentRef, paidAt: now })
    .where(and(eq(payments.id, id), eq(payments.status, "open")))
    .returning();
  return row ?? null;
}

/** The paid payment behind an item (to refund it), if any. */
export async function paidPaymentFor(db: Db, item: string, itemId: string) {
  if (!UUID.test(itemId)) return null;
  const [row] = await db
    .select()
    .from(payments)
    .where(and(eq(payments.item, item), eq(payments.itemId, itemId), eq(payments.status, "paid")));
  return row ?? null;
}

export async function markRefunded(db: Db, id: string, now = new Date()) {
  await db
    .update(payments)
    .set({ status: "refunded", refundedAt: now })
    .where(and(eq(payments.id, id), eq(payments.status, "paid")));
}

// --- Promotions ----------------------------------------------------------------------------------

/**
 * A promotion that's been paid for moves into review. Unpaid ones never reach the review queue,
 * the carousel or the employer's "in review" list as anything but "Waiting for payment".
 */
export async function releasePaidPromotion(db: Db, promotionId: string) {
  await db
    .update(promotions)
    .set({ status: "pending" })
    .where(and(eq(promotions.id, promotionId), eq(promotions.status, "unpaid")));
}

// --- API keys ----------------------------------------------------------------------------------

/**
 * Put a person's API keys on the plan their purchases earn: Developer API if they bought it, else
 * Employer if a company they're on has Hire or Workforce, else Free. Keys on a custom quota (a
 * hand-made deal) are left alone.
 */
export async function syncKeyPlans(
  db: Db,
  userId: string,
): Promise<"free" | "developer" | "employer"> {
  let plan: "free" | "developer" | "employer" = "free";
  if (await hasFeature(db, { ownerType: "user", ownerId: userId }, "developer_api")) {
    plan = "developer";
  } else {
    const teams = await db
      .select({ companyId: companyMembers.companyId })
      .from(companyMembers)
      .where(eq(companyMembers.userId, userId));
    for (const t of teams) {
      if (await hasFeature(db, { ownerType: "company", ownerId: t.companyId }, "employer_api")) {
        plan = "employer";
        break;
      }
    }
  }
  await db
    .update(apiKeys)
    .set({ plan })
    .where(and(eq(apiKeys.userId, userId), isNull(apiKeys.monthlyQuota)));
  return plan;
}

/** Everyone on a company's team, to re-sync their keys when its plan changes. */
export async function teamUserIds(db: Db, companyId: string): Promise<string[]> {
  if (!UUID.test(companyId)) return [];
  const rows = await db
    .select({ userId: companyMembers.userId })
    .from(companyMembers)
    .where(eq(companyMembers.companyId, companyId));
  return rows.map((r) => r.userId);
}

// --- Usage limits ------------------------------------------------------------------------------

const monthStart = (now: Date) => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));

/**
 * How many tailored resumes a member has left this month, or null when unlimited. Downloading the
 * same job's resume again never counts twice.
 */
export async function tailoringLeft(
  db: Db,
  userId: string,
  unlimited: boolean,
  exceptJobId?: string,
  now = new Date(),
): Promise<number | null> {
  if (unlimited) return null;
  const conds = [
    eq(tailoredResumes.userId, userId),
    gte(tailoredResumes.downloadedAt, monthStart(now)),
  ];
  if (exceptJobId && UUID.test(exceptJobId)) conds.push(ne(tailoredResumes.jobId, exceptJobId));
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(tailoredResumes)
    .where(and(...conds));
  return Math.max(0, FREE_TAILORED_PER_MONTH - (row?.n ?? 0));
}

// --- Revenue -----------------------------------------------------------------------------------

export interface Revenue {
  /** Monthly recurring revenue from paying (not trialing) plans, in cents. */
  mrrCents: number;
  payingByPlan: Record<PlanKey, number>;
  trials: number;
  /** Promotions paid this calendar month, less refunds, in cents. */
  promotionsThisMonthCents: number;
  promotionsThisMonth: number;
}

export async function revenue(db: Db, now = new Date()): Promise<Revenue> {
  const subs = await db
    .select({
      plan: subscriptions.plan,
      status: subscriptions.status,
      amount: subscriptions.amountCents,
    })
    .from(subscriptions)
    .where(inArray(subscriptions.status, [...LIVE_STATUSES]));
  const payingByPlan = { plus: 0, developer: 0, hire: 0, workforce: 0 } as Record<PlanKey, number>;
  let mrrCents = 0;
  let trials = 0;
  for (const s of subs) {
    if (!isPlanKey(s.plan)) continue;
    if (s.status === "trialing") {
      trials++;
      continue;
    }
    payingByPlan[s.plan]++;
    mrrCents += s.amount;
  }
  const [promo] = await db
    .select({
      cents: sql<number>`coalesce(sum(${payments.amountCents}), 0)::int`,
      n: sql<number>`count(*)::int`,
    })
    .from(payments)
    .where(
      and(
        eq(payments.item, "promotion"),
        eq(payments.status, "paid"),
        gte(payments.paidAt, monthStart(now)),
      ),
    );
  return {
    mrrCents,
    payingByPlan,
    trials,
    promotionsThisMonthCents: promo?.cents ?? 0,
    promotionsThisMonth: promo?.n ?? 0,
  };
}
