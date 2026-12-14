import type { Metadata } from "next";
import { money, readFakeToken } from "@samepath/billing";
import { Button } from "@samepath/ui";
import { notFound } from "next/navigation";
import { mode } from "@/lib/billing";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Test checkout", robots: { index: false } };

/**
 * Stands in for Stripe's hosted checkout when the site runs with BILLING_FAKE=1 (tests and demos).
 * Nothing is charged; "Pay" completes the purchase through the same handler as Stripe's webhook.
 */
export default async function FakeCheckoutPage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string }>;
}) {
  if (mode() !== "fake") notFound();
  const { token = "" } = await searchParams;
  const s = readFakeToken(token, process.env.AUTH_SECRET ?? "");
  if (!s) notFound();
  const what = s.tags.plan ? `Samepath ${s.tags.plan}` : "Home page promotion";
  return (
    <div className="sw-container checkout-page">
      <p className="checkout-tag">Test mode · no card is charged</p>
      <h1 className="sw-h1">{what}</h1>
      <p className="plan-amount sw-numeric">
        {money(s.amountCents)}
        {s.mode === "subscription" ? <span className="sw-small sw-muted"> / month</span> : null}
      </p>
      {s.trialDays ? (
        <p className="sw-muted">{s.trialDays}-day free trial: nothing is due today.</p>
      ) : null}
      <form method="post" action="/api/billing/fake">
        <input type="hidden" name="token" value={token} />
        <Button type="submit" variant="primary">
          {s.trialDays ? "Start free trial" : `Pay ${money(s.amountCents)}`}
        </Button>
      </form>
    </div>
  );
}
