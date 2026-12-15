import { saveTailoredResume } from "@samepath/members";
import { track } from "@samepath/ops";
import { after } from "next/server";
import { tailoringLeft } from "@samepath/billing";
import { userHas } from "@/lib/billing";
import { db } from "@/lib/db";
import { loadResume, resumeResponse } from "@/lib/resume";
import { currentUserId } from "@/lib/session";

export const dynamic = "force-dynamic";

/**
 * The resume tailored to this job, as a PDF (default) or plain text. Downloading keeps a copy with
 * the job, so the member can see later exactly what they sent.
 */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const userId = await currentUserId();
  if (!userId) return new Response("Sign in first", { status: 401 });
  const url = new URL(request.url);
  const format = url.searchParams.get("format") === "txt" ? "txt" : "pdf";
  const loaded = await loadResume(userId, {
    jobId: (await params).id,
    sp: { hide: url.searchParams.get("hide") ?? "" },
  });
  if (!loaded?.job) return new Response("Not found", { status: 404 });
  const { doc, hidden, job } = loaded;
  const left = await tailoringLeft(
    db(),
    userId,
    await userHas(userId, "unlimited_tailoring"),
    job.id,
  );
  if (left === 0) {
    return Response.redirect(new URL(`/jobs/${job.id}/resume`, request.url), 303);
  }
  await saveTailoredResume(db(), userId, job.id, doc, [...hidden]);
  after(() => track("resume_downloaded", { userId, format, tailored: true, jobId: job.id }));
  return resumeResponse(doc, format);
}
