import { getJob } from "@samepath/search";
import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { previewable, toPreview } from "@/lib/preview";

export const dynamic = "force-dynamic";

/**
 * One job for the search page's preview pane. Same data a job page shows publicly, so it can be
 * cached briefly; views are only counted when someone opens the job page itself.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const job = await getJob(db(), (await params).id);
  if (!previewable(job)) return NextResponse.json({ error: "not found" }, { status: 404 });
  return NextResponse.json(toPreview(job), {
    headers: { "Cache-Control": "public, max-age=60, s-maxage=300" },
  });
}
