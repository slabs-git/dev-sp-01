/**
 * Talking to the payment provider. Stripe over its REST API (no SDK: four calls don't need one),
 * or a fake for tests and demos that completes checkout on our own site.
 *
 * Which one runs comes from the environment:
 *   STRIPE_SECRET_KEY set   → "stripe" (live or test keys; webhooks need STRIPE_WEBHOOK_SECRET)
 *   BILLING_FAKE=1          → "fake"   (never set this on the real site)
 *   neither                 → "off"    (nothing is for sale; every feature stays open, as before)
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import type { OwnerType, PlanKey } from "./catalog.js";

export type BillingMode = "stripe" | "fake" | "off";

export function billingMode(env: NodeJS.ProcessEnv = process.env): BillingMode {
  if (env.STRIPE_SECRET_KEY) return "stripe";
  if (env.BILLING_FAKE === "1") return "fake";
  return "off";
}

/** What we tag every checkout with, so the webhook knows what was bought and for whom. */
export interface CheckoutTags {
  ownerType: OwnerType;
  ownerId: string;
  /** Set for a plan. */
  plan?: PlanKey;
  /** Set for a one-off payment: our payments row. */
  paymentId?: string;
}

export interface CheckoutRequest {
  mode: "subscription" | "payment";
  tags: CheckoutTags;
  /** Product name on the checkout page. */
  name: string;
  amountCents: number;
  trialDays?: number;
  customerId?: string | null;
  email?: string | null;
  successUrl: string;
  cancelUrl: string;
}

export interface Checkout {
  id: string;
  url: string;
}

const STRIPE = "https://api.stripe.com/v1";

/** Stripe's form encoding: nested objects become a[b][c]=v. */
export function formEncode(value: Record<string, unknown>): string {
  const out: string[] = [];
  const walk = (prefix: string, v: unknown) => {
    if (v === undefined || v === null) return;
    if (typeof v === "object") {
      for (const [k, inner] of Object.entries(v as Record<string, unknown>)) {
        walk(prefix ? `${prefix}[${k}]` : k, inner);
      }
      return;
    }
    out.push(
      `${encodeURIComponent(prefix)}=${encodeURIComponent(typeof v === "string" ? v : JSON.stringify(v))}`,
    );
  };
  walk("", value);
  return out.join("&");
}

type Fetch = typeof fetch;

async function stripe<T>(
  key: string,
  path: string,
  body: Record<string, unknown>,
  doFetch: Fetch = fetch,
): Promise<T> {
  const res = await doFetch(`${STRIPE}${path}`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${key}`,
      "content-type": "application/x-www-form-urlencoded",
    },
    body: formEncode(body),
  });
  const json = (await res.json()) as T & { error?: { message?: string } };
  if (!res.ok) throw new Error(`Stripe ${path}: ${json.error?.message ?? String(res.status)}`);
  return json;
}

const metadata = (t: CheckoutTags) => ({
  owner_type: t.ownerType,
  owner_id: t.ownerId,
  plan: t.plan,
  payment_id: t.paymentId,
});

/** Start a Stripe Checkout session. Prices are sent inline, so no Stripe dashboard setup. */
export async function stripeCheckout(
  key: string,
  req: CheckoutRequest,
  doFetch?: Fetch,
): Promise<Checkout> {
  const priceData = {
    currency: "usd",
    unit_amount: req.amountCents,
    product_data: { name: req.name },
    ...(req.mode === "subscription" ? { recurring: { interval: "month" } } : {}),
  };
  const body: Record<string, unknown> = {
    mode: req.mode,
    success_url: req.successUrl,
    cancel_url: req.cancelUrl,
    line_items: { 0: { quantity: 1, price_data: priceData } },
    metadata: metadata(req.tags),
    allow_promotion_codes: "true",
    ...(req.customerId
      ? { customer: req.customerId }
      : req.email
        ? { customer_email: req.email }
        : {}),
    ...(req.mode === "subscription"
      ? {
          subscription_data: {
            metadata: metadata(req.tags),
            ...(req.trialDays ? { trial_period_days: req.trialDays } : {}),
          },
        }
      : {
          customer_creation: req.customerId ? undefined : "always",
          payment_intent_data: { metadata: metadata(req.tags) },
        }),
  };
  const s = await stripe<{ id: string; url: string }>(key, "/checkout/sessions", body, doFetch);
  return { id: s.id, url: s.url };
}

/** Stripe's hosted page where a customer changes card, plan or cancels. */
export async function stripePortal(
  key: string,
  customerId: string,
  returnUrl: string,
  doFetch?: Fetch,
): Promise<string> {
  const s = await stripe<{ url: string }>(
    key,
    "/billing_portal/sessions",
    { customer: customerId, return_url: returnUrl },
    doFetch,
  );
  return s.url;
}

export async function stripeRefund(key: string, paymentIntent: string, doFetch?: Fetch) {
  await stripe(key, "/refunds", { payment_intent: paymentIntent }, doFetch);
}

/**
 * Check a webhook's Stripe-Signature header (t=…,v1=…) against the endpoint secret. Rejects
 * anything older than five minutes, so a captured request can't be replayed later.
 */
export function verifyStripeSignature(
  payload: string,
  header: string | null,
  secret: string,
  now = Date.now(),
  toleranceSeconds = 300,
): boolean {
  if (!header) return false;
  const parts = header.split(",").map((p) => p.split("="));
  const t = parts.find(([k]) => k === "t")?.[1];
  const sigs = parts.filter(([k]) => k === "v1").map(([, v]) => v ?? "");
  if (!t || !sigs.length || !/^\d+$/.test(t)) return false;
  if (Math.abs(now / 1000 - Number(t)) > toleranceSeconds) return false;
  const expected = createHmac("sha256", secret).update(`${t}.${payload}`).digest();
  return sigs.some((s) => {
    const got = Buffer.from(s, "hex");
    return got.length === expected.length && timingSafeEqual(got, expected);
  });
}

/** Sign a payload the way Stripe does (used by tests and the fake). */
export function signStripePayload(payload: string, secret: string, now = Date.now()): string {
  const t = Math.floor(now / 1000);
  const v1 = createHmac("sha256", secret)
    .update(`${String(t)}.${payload}`)
    .digest("hex");
  return `t=${String(t)},v1=${v1}`;
}

// --- The fake --------------------------------------------------------------------------------

/**
 * A fake checkout is a signed token holding the request; opening /api/billing/fake?token=… on our
 * own site completes it exactly as Stripe's webhook would. Signed with AUTH_SECRET so nobody can
 * mint a paid plan by editing a URL even if the fake were left on by mistake.
 */
export interface FakeSession {
  id: string;
  mode: CheckoutRequest["mode"];
  tags: CheckoutTags;
  amountCents: number;
  trialDays: number;
  successUrl: string;
}

export function fakeToken(session: FakeSession, secret: string): string {
  const body = Buffer.from(JSON.stringify(session)).toString("base64url");
  const sig = createHmac("sha256", secret).update(body).digest("base64url");
  return `${body}.${sig}`;
}

export function readFakeToken(token: string, secret: string): FakeSession | null {
  const [body, sig] = token.split(".");
  if (!body || !sig) return null;
  const expected = createHmac("sha256", secret).update(body).digest("base64url");
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try {
    return JSON.parse(Buffer.from(body, "base64url").toString()) as FakeSession;
  } catch {
    return null;
  }
}

/** The events Stripe would send for a completed checkout, so the fake runs the real handler. */
export function fakeEvents(s: FakeSession, now = Date.now()) {
  const metadata = {
    owner_type: s.tags.ownerType,
    owner_id: s.tags.ownerId,
    ...(s.tags.plan ? { plan: s.tags.plan } : {}),
    ...(s.tags.paymentId ? { payment_id: s.tags.paymentId } : {}),
  };
  const customer = `cus_fake_${s.tags.ownerId}`;
  if (s.mode === "payment") {
    return [
      {
        type: "checkout.session.completed",
        data: {
          object: {
            id: s.id,
            mode: "payment",
            customer,
            payment_status: "paid",
            payment_intent: `pi_fake_${s.id}`,
            metadata,
          },
        },
      },
    ];
  }
  const sub = `sub_fake_${s.id}`;
  return [
    {
      type: "checkout.session.completed",
      data: { object: { id: s.id, mode: "subscription", customer, subscription: sub, metadata } },
    },
    {
      type: "customer.subscription.created",
      data: {
        object: {
          id: sub,
          customer,
          status: s.trialDays ? "trialing" : "active",
          cancel_at_period_end: false,
          current_period_end: Math.floor(now / 1000) + (s.trialDays || 30) * 86_400,
          items: { data: [{ price: { unit_amount: s.amountCents } }] },
          metadata,
        },
      },
    },
  ];
}
