import { describe, expect, it, vi } from "vitest";
import {
  billingMode,
  fakeEvents,
  fakeToken,
  formEncode,
  isPlanKey,
  money,
  planFor,
  PLANS,
  promotionPrice,
  readFakeToken,
  signStripePayload,
  stripeCheckout,
  stripePortal,
  stripeRefund,
  verifyStripeSignature,
} from "../src/index.js";

describe("catalog", () => {
  it("sells each feature from its cheapest plan", () => {
    expect(planFor("candidates").key).toBe("hire");
    expect(planFor("planning").key).toBe("workforce");
    expect(planFor("unlimited_tailoring").key).toBe("plus");
    expect(planFor("developer_api").key).toBe("developer");
  });

  it("keeps company plans on companies and personal plans on people", () => {
    expect(PLANS.hire.owner).toBe("company");
    expect(PLANS.workforce.owner).toBe("company");
    expect(PLANS.plus.owner).toBe("user");
    expect(PLANS.workforce.features).toEqual(expect.arrayContaining([...PLANS.hire.features]));
  });

  it("prices promotions by length", () => {
    expect(promotionPrice(7)).toBeLessThan(promotionPrice(14));
    expect(promotionPrice(14)).toBeLessThan(promotionPrice(30));
    expect(() => promotionPrice(3)).toThrow();
  });

  it("formats money", () => {
    expect(money(900)).toBe("$9");
    expect(money(39900)).toBe("$399");
    expect(money(950)).toBe("$9.50");
    expect(money(1_000_000)).toBe("$10,000");
  });

  it("recognises plan keys", () => {
    expect(isPlanKey("hire")).toBe(true);
    expect(isPlanKey("gold")).toBe(false);
    expect(isPlanKey(3)).toBe(false);
  });
});

describe("billing mode", () => {
  it("prefers Stripe, then the fake, else off", () => {
    expect(billingMode({ STRIPE_SECRET_KEY: "sk_test_x", BILLING_FAKE: "1" })).toBe("stripe");
    expect(billingMode({ BILLING_FAKE: "1" })).toBe("fake");
    expect(billingMode({})).toBe("off");
  });
});

describe("stripe", () => {
  it("encodes nested forms the way Stripe reads them", () => {
    expect(formEncode({ a: 1, b: { c: "x y", d: { 0: { e: true } } }, skip: undefined })).toBe(
      "a=1&b%5Bc%5D=x%20y&b%5Bd%5D%5B0%5D%5Be%5D=true",
    );
  });

  it("starts a subscription checkout with inline prices, a trial and tags", async () => {
    const doFetch = vi.fn(() =>
      Promise.resolve(new Response(JSON.stringify({ id: "cs_1", url: "https://checkout/x" }))),
    );
    const out = await stripeCheckout(
      "sk_test",
      {
        mode: "subscription",
        tags: { ownerType: "company", ownerId: "c1", plan: "hire" },
        name: "Samepath Hire",
        amountCents: 9900,
        trialDays: 14,
        email: "a@b.co",
        successUrl: "https://s/ok",
        cancelUrl: "https://s/no",
      },
      doFetch,
    );
    expect(out).toEqual({ id: "cs_1", url: "https://checkout/x" });
    const [url, init] = doFetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.stripe.com/v1/checkout/sessions");
    const body = decodeURIComponent(init.body as string);
    expect(body).toContain("line_items[0][price_data][recurring][interval]=month");
    expect(body).toContain("line_items[0][price_data][unit_amount]=9900");
    expect(body).toContain("subscription_data[trial_period_days]=14");
    expect(body).toContain("subscription_data[metadata][plan]=hire");
    expect(body).toContain("customer_email=a@b.co");
  });

  it("starts a one-off payment for an existing customer", async () => {
    const doFetch = vi.fn(() =>
      Promise.resolve(new Response(JSON.stringify({ id: "cs_2", url: "https://checkout/y" }))),
    );
    await stripeCheckout(
      "sk_test",
      {
        mode: "payment",
        tags: { ownerType: "company", ownerId: "c1", paymentId: "p1" },
        name: "Promotion",
        amountCents: 7900,
        customerId: "cus_1",
        successUrl: "https://s/ok",
        cancelUrl: "https://s/no",
      },
      doFetch,
    );
    const body = decodeURIComponent(
      (doFetch.mock.calls[0] as unknown as [string, RequestInit])[1].body as string,
    );
    expect(body).toContain("customer=cus_1");
    expect(body).toContain("payment_intent_data[metadata][payment_id]=p1");
    expect(body).not.toContain("recurring");
  });

  it("opens the portal, refunds, and surfaces Stripe's error message", async () => {
    const ok = vi.fn(() =>
      Promise.resolve(new Response(JSON.stringify({ url: "https://portal" }))),
    );
    expect(await stripePortal("sk", "cus_1", "https://back", ok as unknown as typeof fetch)).toBe(
      "https://portal",
    );
    await stripeRefund("sk", "pi_1", ok);
    const bad = vi.fn(() =>
      Promise.resolve(
        new Response(JSON.stringify({ error: { message: "No such customer" } }), { status: 400 }),
      ),
    );
    await expect(
      stripePortal("sk", "cus_x", "https://b", bad as unknown as typeof fetch),
    ).rejects.toThrow("No such customer");
  });

  it("accepts only fresh, correctly signed webhooks", () => {
    const now = Date.UTC(2026, 11, 14);
    const header = signStripePayload('{"a":1}', "whsec", now);
    expect(verifyStripeSignature('{"a":1}', header, "whsec", now)).toBe(true);
    expect(verifyStripeSignature('{"a":2}', header, "whsec", now)).toBe(false);
    expect(verifyStripeSignature('{"a":1}', header, "other", now)).toBe(false);
    expect(verifyStripeSignature('{"a":1}', header, "whsec", now + 600_000)).toBe(false);
    expect(verifyStripeSignature('{"a":1}', null, "whsec", now)).toBe(false);
    expect(verifyStripeSignature('{"a":1}', "t=abc,v1=00", "whsec", now)).toBe(false);
  });
});

describe("fake checkout", () => {
  const session = {
    id: "fake_1",
    mode: "subscription" as const,
    tags: { ownerType: "user" as const, ownerId: "u1", plan: "plus" as const },
    amountCents: 900,
    trialDays: 0,
    successUrl: "/account",
  };

  it("round-trips a signed token and rejects a tampered one", () => {
    const token = fakeToken(session, "secret");
    expect(readFakeToken(token, "secret")).toEqual(session);
    expect(readFakeToken(token, "wrong")).toBeNull();
    expect(readFakeToken(`${token}x`, "secret")).toBeNull();
    expect(readFakeToken("nope", "secret")).toBeNull();
  });

  it("produces Stripe-shaped events", () => {
    const sub = fakeEvents(session);
    expect(sub.map((e) => e.type)).toEqual([
      "checkout.session.completed",
      "customer.subscription.created",
    ]);
    const pay = fakeEvents({
      ...session,
      mode: "payment",
      tags: { ownerType: "company", ownerId: "c1", paymentId: "p1" },
    });
    expect(pay[0]?.data.object).toMatchObject({ payment_status: "paid", mode: "payment" });
  });
});
