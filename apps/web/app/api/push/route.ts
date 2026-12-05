import { removePushSubscriptions, savePushSubscription } from "@samepath/members";
import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { currentUserId } from "@/lib/session";

export const dynamic = "force-dynamic";

/** Same-origin only: the browser sends Origin on fetch POST/DELETE. */
function sameOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");
  return !!origin && origin === new URL(request.url).origin;
}

/** Save this browser's push subscription for the signed-in person. */
export async function POST(request: Request) {
  const userId = await currentUserId();
  if (!userId || !sameOrigin(request)) return NextResponse.json({ ok: false }, { status: 403 });
  const body = (await request.json().catch(() => null)) as {
    endpoint?: string;
    keys?: { p256dh?: string; auth?: string };
  } | null;
  const ok =
    !!body?.endpoint &&
    !!body.keys?.p256dh &&
    !!body.keys.auth &&
    (await savePushSubscription(db(), userId, {
      endpoint: body.endpoint,
      keys: { p256dh: body.keys.p256dh, auth: body.keys.auth },
    }));
  return NextResponse.json({ ok }, { status: ok ? 200 : 400 });
}

/** Stop push on this browser (or every browser, with no endpoint). */
export async function DELETE(request: Request) {
  const userId = await currentUserId();
  if (!userId || !sameOrigin(request)) return NextResponse.json({ ok: false }, { status: 403 });
  const body = (await request.json().catch(() => null)) as { endpoint?: string } | null;
  await removePushSubscriptions(db(), userId, body?.endpoint);
  return NextResponse.json({ ok: true });
}
