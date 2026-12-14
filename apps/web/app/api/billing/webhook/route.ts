import { handleEvent, verifyStripeSignature, type ProviderEvent } from "@samepath/billing";
import { db } from "@/lib/db";
import { hooks } from "@/lib/billing";

export const dynamic = "force-dynamic";

/**
 * Stripe's webhook. Point an endpoint at /api/billing/webhook in the Stripe dashboard with the
 * events checkout.session.completed and customer.subscription.created/updated/deleted, and put
 * its signing secret in STRIPE_WEBHOOK_SECRET. Anything unsigned or stale is refused.
 */
export async function POST(request: Request) {
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!secret) return new Response("Billing webhooks aren't set up", { status: 503 });
  const payload = await request.text();
  if (!verifyStripeSignature(payload, request.headers.get("stripe-signature"), secret)) {
    return new Response("Bad signature", { status: 400 });
  }
  const event = JSON.parse(payload) as ProviderEvent;
  const result = await handleEvent(db(), event, hooks);
  return Response.json({ received: true, result });
}
