/**
 * Turning provider events into rows. Stripe's webhook and the fake checkout both end up here,
 * with events in Stripe's shape, so the fake exercises the same code the real thing runs.
 * Every branch is idempotent: Stripe retries, and events can arrive in any order.
 */
import { subscriptions, type Db } from "@samepath/db";
import { isPlanKey, PLANS, type PlanKey } from "./catalog.js";
import { markPaymentPaid, saveCustomer, upsertSubscription, type Owner } from "./store.js";

export interface ProviderEvent {
  type: string;
  data: { object: Record<string, unknown> };
}

export interface EventHooks {
  /** A one-off payment went through (e.g. release the promotion into review). */
  onPaid?: (payment: { id: string; item: string; itemId: string }) => Promise<void>;
  /** An owner's plans changed (e.g. move their API keys to the new quota). */
  onPlansChanged?: (owner: Owner) => Promise<void>;
}

type Meta = Partial<Record<"owner_type" | "owner_id" | "plan" | "payment_id", string>>;

const str = (v: unknown): string | null => (typeof v === "string" && v ? v : null);
const idOf = (v: unknown): string | null =>
  str(v) ?? (v && typeof v === "object" ? str((v as { id?: unknown }).id) : null);

function ownerOf(meta: Meta): Owner | null {
  const t = meta.owner_type;
  if ((t !== "user" && t !== "company") || !meta.owner_id) return null;
  return { ownerType: t, ownerId: meta.owner_id };
}

const secondsToDate = (v: unknown) => (typeof v === "number" ? new Date(v * 1000) : null);

/** What happened, for logs: "subscription hire trialing", "payment paid", "ignored". */
export async function handleEvent(
  db: Db,
  event: ProviderEvent,
  hooks: EventHooks = {},
  now = new Date(),
): Promise<string> {
  const o = event.data.object;
  const meta = (o.metadata ?? {}) as Meta;
  const owner = ownerOf(meta);

  if (event.type === "checkout.session.completed") {
    const customer = idOf(o.customer);
    if (owner && customer) await saveCustomer(db, owner, customer);
    if (o.mode === "payment") {
      if (o.payment_status !== "paid" || !meta.payment_id) return "payment not paid";
      const paid = await markPaymentPaid(db, meta.payment_id, idOf(o.payment_intent), now);
      if (paid) await hooks.onPaid?.({ id: paid.id, item: paid.item, itemId: paid.itemId });
      return paid ? "payment paid" : "payment already recorded";
    }
    // A subscription checkout: the customer.subscription.* events carry its real status. Record
    // it here too, so the plan works the moment the buyer is back on our site.
    const ref = idOf(o.subscription);
    if (!owner || !ref || !isPlanKey(meta.plan)) return "ignored";
    await upsertIfNew(db, { ...owner, providerRef: ref, plan: meta.plan, now });
    await hooks.onPlansChanged?.(owner);
    return `subscription ${meta.plan} started`;
  }

  if (event.type.startsWith("customer.subscription.")) {
    const ref = idOf(o.id);
    if (!owner || !ref || !isPlanKey(meta.plan)) return "ignored";
    const items = (o.items as { data?: Record<string, unknown>[] } | undefined)?.data ?? [];
    const item = items[0] ?? {};
    const price = (item.price ?? {}) as { unit_amount?: unknown };
    const status = event.type === "customer.subscription.deleted" ? "canceled" : str(o.status);
    await upsertSubscription(
      db,
      {
        ...owner,
        providerRef: ref,
        plan: meta.plan,
        status: status ?? "incomplete",
        amountCents:
          typeof price.unit_amount === "number" ? price.unit_amount : PLANS[meta.plan].monthlyCents,
        // Newer API versions moved the period end onto the subscription item.
        currentPeriodEnd:
          secondsToDate(o.current_period_end) ?? secondsToDate(item.current_period_end),
        cancelAtPeriodEnd: o.cancel_at_period_end === true,
      },
      now,
    );
    await hooks.onPlansChanged?.(owner);
    return `subscription ${meta.plan} ${status ?? "incomplete"}`;
  }

  return "ignored";
}

async function upsertIfNew(
  db: Db,
  s: Owner & { providerRef: string; plan: PlanKey; now: Date },
): Promise<void> {
  const plan = PLANS[s.plan];
  await db
    .insert(subscriptions)
    .values({
      ownerType: s.ownerType,
      ownerId: s.ownerId,
      providerRef: s.providerRef,
      plan: s.plan,
      status: plan.trialDays ? "trialing" : "active",
      amountCents: plan.monthlyCents,
      currentPeriodEnd: new Date(s.now.getTime() + (plan.trialDays || 30) * 86_400_000),
    })
    .onConflictDoNothing();
}
