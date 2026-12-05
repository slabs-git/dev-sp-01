import { recordJobEvent } from "@samepath/employers";
import { track } from "@samepath/ops";
import { getJob } from "@samepath/search";
import { after } from "next/server";
import { db } from "@/lib/db";
import { currentUserId } from "@/lib/session";

export const dynamic = "force-dynamic";

/**
 * Apply link: count the click for the employer's stats, then send the person to the employer's own
 * application. Only http(s) targets are followed.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const job = await getJob(db(), (await params).id);
  if (!job || job.hiddenAt || !/^https?:\/\//i.test(job.applyUrl))
    return new Response("Not found", { status: 404 });
  // Posts awaiting review aren't public, and neither are their apply links.
  if (job.reviewStatus && job.reviewStatus !== "approved")
    return new Response("Not found", { status: 404 });
  const userId = await currentUserId();
  await recordJobEvent(db(), job.id, "apply_click", userId);
  after(() => track("apply_clicked", { jobId: job.id, company: job.companyDomain, userId }));
  return new Response(null, {
    status: 302,
    headers: { location: job.applyUrl, "cache-control": "no-store", "x-robots-tag": "noindex" },
  });
}
