import {
  apiKeys,
  companies,
  companyMembers,
  jobs,
  payments,
  promotions,
  sources,
  subscriptions,
  tailoredResumes,
  users,
} from "@samepath/db";
import { createTestDb } from "@samepath/db/testing";
import { eq, sql } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  activePlans,
  customerFor,
  fakeEvents,
  FREE_TAILORED_PER_MONTH,
  handleEvent,
  hasFeature,
  markRefunded,
  paidPaymentFor,
  releasePaidPromotion,
  revenue,
  setPaymentCheckout,
  startPayment,
  syncKeyPlans,
  teamUserIds,
  tailoringLeft,
} from "../src/index.js";

const url = process.env.DATABASE_URL;
if (!url && process.env.CI) throw new Error("DATABASE_URL must be set in CI");
const testDb = url ? await createTestDb("billing") : undefined;
afterAll(() => testDb?.close());

const NOW = new Date("2026-12-14T12:00:00Z");

describe.skipIf(!testDb)("billing store", () => {
  const db = testDb!.db;
  let user: string;
  let company: string;
  let job: string;

  beforeEach(async () => {
    await db.execute(
      sql`truncate users, companies, sources, jobs, subscriptions, payments, billing_customers cascade`,
    );
    const [u] = await db.insert(users).values({ email: "buyer@example.com" }).returning();
    const [c] = await db
      .insert(companies)
      .values({ name: "Acme", domain: "acme.example" })
      .returning();
    const [s] = await db
      .insert(sources)
      .values({ kind: "ats", name: "gh:acme", companyId: c!.id })
      .returning();
    const [j] = await db
      .insert(jobs)
      .values({
        companyId: c!.id,
        sourceId: s!.id,
        externalId: "1",
        title: "Analyst",
        normalizedTitle: "analyst",
        descriptionHtml: "",
        descriptionText: "",
        applyUrl: "https://acme.example/1",
        fingerprint: "f1",
      })
      .returning();
    user = u!.id;
    company = c!.id;
    job = j!.id;
  });

  it("grants a company plan from checkout, follows Stripe's status, and ends it on delete", async () => {
    const owner = { ownerType: "company" as const, ownerId: company };
    const changed = vi.fn(() => Promise.resolve());
    expect(await hasFeature(db, owner, "candidates")).toBe(false);

    const [done, created] = fakeEvents(
      {
        id: "cs_1",
        mode: "subscription",
        tags: { ...owner, plan: "hire" },
        amountCents: 9900,
        trialDays: 14,
        successUrl: "/",
      },
      NOW.getTime(),
    );
    expect(await handleEvent(db, done!, { onPlansChanged: changed }, NOW)).toBe(
      "subscription hire started",
    );
    expect(await customerFor(db, owner)).toBe(`cus_fake_${company}`);
    expect(await hasFeature(db, owner, "candidates")).toBe(true);
    expect(await hasFeature(db, owner, "planning")).toBe(false);
    expect((await activePlans(db, owner))[0]).toMatchObject({ plan: "hire", trialing: true });

    // The same checkout replayed doesn't make a second row.
    await handleEvent(db, done!, {}, NOW);
    expect(await db.select().from(subscriptions)).toHaveLength(1);

    await handleEvent(db, created!, {}, NOW);
    const paying = structuredClone(created!);
    paying.type = "customer.subscription.updated";
    (paying.data.object as Record<string, unknown>).status = "active";
    await handleEvent(db, paying, {}, NOW);
    expect((await revenue(db, NOW)).mrrCents).toBe(9900);
    expect((await revenue(db, NOW)).payingByPlan.hire).toBe(1);

    const gone = structuredClone(paying);
    gone.type = "customer.subscription.deleted";
    expect(await handleEvent(db, gone, { onPlansChanged: changed }, NOW)).toBe(
      "subscription hire canceled",
    );
    expect(await hasFeature(db, owner, "candidates")).toBe(false);
    expect(changed).toHaveBeenCalledTimes(2);
  });

  it("reads the period end from the subscription item on newer API versions", async () => {
    const owner = { ownerType: "user" as const, ownerId: user };
    await handleEvent(
      db,
      {
        type: "customer.subscription.updated",
        data: {
          object: {
            id: "sub_9",
            status: "active",
            items: { data: [{ current_period_end: 1_800_000_000, price: {} }] },
            metadata: { owner_type: "user", owner_id: user, plan: "plus" },
          },
        },
      },
      {},
      NOW,
    );
    const [p] = await activePlans(db, owner);
    expect(p?.currentPeriodEnd?.getTime()).toBe(1_800_000_000_000);
    const [row] = await db.select().from(subscriptions);
    expect(row?.amountCents).toBe(900);
  });

  it("ignores events it can't place", async () => {
    expect(await handleEvent(db, { type: "invoice.paid", data: { object: {} } })).toBe("ignored");
    expect(
      await handleEvent(db, {
        type: "customer.subscription.updated",
        data: { object: { id: "sub_1", metadata: { owner_type: "x", owner_id: user } } },
      }),
    ).toBe("ignored");
    expect(
      await handleEvent(db, {
        type: "checkout.session.completed",
        data: { object: { mode: "payment", payment_status: "unpaid", metadata: {} } },
      }),
    ).toBe("payment not paid");
    expect(await activePlans(db, { ownerType: "user", ownerId: "not-a-uuid" })).toEqual([]);
  });

  it("releases a paid promotion into review once, and finds the payment to refund", async () => {
    const [promo] = await db
      .insert(promotions)
      .values({
        companyId: company,
        jobId: job,
        headline: "Join Acme",
        pitch: "Good work",
        status: "unpaid",
        startsAt: NOW,
        endsAt: NOW,
      })
      .returning();
    const owner = { ownerType: "company" as const, ownerId: company };
    const paymentId = await startPayment(db, {
      ...owner,
      item: "promotion",
      itemId: promo!.id,
      amountCents: 7900,
    });
    await setPaymentCheckout(db, paymentId, "cs_pay");
    const onPaid = vi.fn(async (p: { itemId: string }) => {
      await releasePaidPromotion(db, p.itemId);
    });
    const [event] = fakeEvents({
      id: "cs_pay",
      mode: "payment",
      tags: { ...owner, paymentId },
      amountCents: 7900,
      trialDays: 0,
      successUrl: "/",
    });
    expect(await handleEvent(db, event!, { onPaid }, NOW)).toBe("payment paid");
    expect(await handleEvent(db, event!, { onPaid }, NOW)).toBe("payment already recorded");
    expect(onPaid).toHaveBeenCalledTimes(1);
    const [after] = await db.select().from(promotions).where(eq(promotions.id, promo!.id));
    expect(after?.status).toBe("pending");

    const r = await revenue(db, NOW);
    expect(r.promotionsThisMonthCents).toBe(7900);
    expect(r.promotionsThisMonth).toBe(1);

    const paid = await paidPaymentFor(db, "promotion", promo!.id);
    expect(paid?.paymentRef).toBe("pi_fake_cs_pay");
    await markRefunded(db, paid!.id, NOW);
    expect(await paidPaymentFor(db, "promotion", promo!.id)).toBeNull();
    const [row] = await db.select().from(payments);
    expect(row?.status).toBe("refunded");
    expect(await paidPaymentFor(db, "promotion", "nope")).toBeNull();
  });

  it("caps tailored resumes on Free, never counting the same job twice", async () => {
    expect(await tailoringLeft(db, user, true)).toBeNull();
    expect(await tailoringLeft(db, user, false, undefined, NOW)).toBe(FREE_TAILORED_PER_MONTH);
    await db
      .insert(tailoredResumes)
      .values({ userId: user, jobId: job, snapshot: {}, downloadedAt: NOW });
    expect(await tailoringLeft(db, user, false, undefined, NOW)).toBe(FREE_TAILORED_PER_MONTH - 1);
    expect(await tailoringLeft(db, user, false, job, NOW)).toBe(FREE_TAILORED_PER_MONTH);
    // Last month's don't count.
    expect(await tailoringLeft(db, user, false, undefined, new Date("2027-01-02T00:00:00Z"))).toBe(
      FREE_TAILORED_PER_MONTH,
    );
  });

  it("moves API keys to the plan their owner's purchases earn", async () => {
    await db.insert(apiKeys).values([
      { userId: user, name: "a", prefix: "sp_a", keyHash: "h1" },
      { userId: user, name: "deal", prefix: "sp_b", keyHash: "h2", plan: "free", monthlyQuota: 5 },
    ]);
    await db.insert(companyMembers).values({ companyId: company, userId: user, role: "owner" });
    expect(await teamUserIds(db, company)).toEqual([user]);
    expect(await teamUserIds(db, "x")).toEqual([]);
    expect(await syncKeyPlans(db, user)).toBe("free");

    const hire = fakeEvents({
      id: "cs_h",
      mode: "subscription",
      tags: { ownerType: "company", ownerId: company, plan: "hire" },
      amountCents: 9900,
      trialDays: 14,
      successUrl: "/",
    });
    for (const e of hire) await handleEvent(db, e, {}, NOW);
    expect(await syncKeyPlans(db, user)).toBe("employer");

    const dev = fakeEvents({
      id: "cs_d",
      mode: "subscription",
      tags: { ownerType: "user", ownerId: user, plan: "developer" },
      amountCents: 4900,
      trialDays: 0,
      successUrl: "/",
    });
    for (const e of dev) await handleEvent(db, e, {}, NOW);
    expect(await syncKeyPlans(db, user)).toBe("developer");
    const keys = await db.select().from(apiKeys);
    expect(keys.find((k) => k.name === "a")?.plan).toBe("developer");
    expect(keys.find((k) => k.name === "deal")?.plan).toBe("free");
  });
});
