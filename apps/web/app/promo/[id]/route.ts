import { recordPromotionClick } from "@samepath/employers";
import { NextResponse } from "next/server";
import { db } from "@/lib/db";

export const dynamic = "force-dynamic";

/** A click on a promoted slide: counted for the employer, then on to the role. */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const jobId = await recordPromotionClick(db(), (await params).id);
  return NextResponse.redirect(new URL(jobId ? `/jobs/${jobId}` : "/", request.url), 302);
}
