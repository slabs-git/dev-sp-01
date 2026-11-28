import { getJob } from "@samepath/search";
import { notFound, permanentRedirect } from "next/navigation";
import { db } from "@/lib/db";
import { jobPath } from "@/lib/urls";

export const dynamic = "force-dynamic";

/** /jobs/<id> without a slug redirects to the canonical URL (removed listings are gone). */
export default async function JobIdRedirect({ params }: { params: Promise<{ id: string }> }) {
  const job = await getJob(db(), (await params).id);
  if (!job || job.hiddenAt) notFound();
  permanentRedirect(jobPath(job));
}
