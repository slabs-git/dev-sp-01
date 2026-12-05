import { recordPromotionImpressions } from "@samepath/employers";
import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { allow, requestIp } from "@/lib/limits";

export const dynamic = "force-dynamic";

/** The carousel reports which slides were actually shown, once per page view. */
export async function POST(request: Request) {
  const origin = request.headers.get("origin");
  if (!origin || origin !== new URL(request.url).origin)
    return NextResponse.json({ ok: false }, { status: 403 });
  if (!(await allow("promoImpressionPerIp", await requestIp())))
    return NextResponse.json({ ok: false }, { status: 429 });
  const body = (await request.json().catch(() => null)) as { seen?: unknown } | null;
  const ids = Array.isArray(body?.seen)
    ? body.seen.filter((x): x is string => typeof x === "string")
    : [];
  await recordPromotionImpressions(db(), ids);
  return NextResponse.json({ ok: true });
}
