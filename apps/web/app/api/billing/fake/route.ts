import { fakeEvents, handleEvent, readFakeToken } from "@samepath/billing";
import { db } from "@/lib/db";
import { hooks, mode } from "@/lib/billing";
import { safeRedirect } from "@/lib/safe-redirect";

export const dynamic = "force-dynamic";

/**
 * Test-mode checkout (BILLING_FAKE=1, no Stripe key): the "Pay" button on /billing/checkout posts
 * here. It completes the purchase in the signed token by running the same event handler Stripe's
 * webhook runs, then returns to the success page.
 */
export async function POST(request: Request) {
  if (mode() !== "fake") return new Response("Not found", { status: 404 });
  const token = (await request.formData()).get("token");
  const session = readFakeToken(
    typeof token === "string" ? token : "",
    process.env.AUTH_SECRET ?? "",
  );
  if (!session) return new Response("Bad checkout link", { status: 400 });
  for (const event of fakeEvents(session)) await handleEvent(db(), event, hooks);
  return Response.redirect(new URL(safeRedirect(session.successUrl, "/"), request.url), 303);
}
