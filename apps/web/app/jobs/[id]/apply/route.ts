import { recordJobEvent } from "@samepath/employers";
import { getJob } from "@samepath/search";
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
  const listed = !job.reviewStatus || job.reviewStatus === "approved";
  if (listed) await recordJobEvent(db(), job.id, "apply_click", await currentUserId());
  return new Response(null, {
    status: 302,
    headers: { location: job.applyUrl, "cache-control": "no-store", "x-robots-tag": "noindex" },
  });
}
