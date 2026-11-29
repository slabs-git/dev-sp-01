import { recordPromotionClick } from "@samepath/employers";
import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { allow, requestIp } from "@/lib/limits";

export const dynamic = "force-dynamic";

/** A click on a promoted slide: counted for the employer, then on to the role. */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const id = (await params).id;
  // Router prefetches and scripted repeats aren't clicks; they still get the redirect.
  const prefetch =
    request.headers.has("next-router-prefetch") ||
    /prefetch/i.test(request.headers.get("sec-purpose") ?? request.headers.get("purpose") ?? "");
  const count = !prefetch && (await allow("promoClickPerIp", await requestIp()));
  const jobId = await recordPromotionClick(db(), id, { count });
  return NextResponse.redirect(new URL(jobId ? `/jobs/${jobId}` : "/", request.url), {
    status: 302,
    headers: { "cache-control": "no-store", "x-robots-tag": "noindex" },
  });
}
