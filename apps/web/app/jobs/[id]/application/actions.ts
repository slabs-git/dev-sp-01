"use server";

import { applyToJob } from "@samepath/employers";
import { companyMembers } from "@samepath/db";
import { track } from "@samepath/ops";
import { and, eq, inArray } from "drizzle-orm";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { db } from "@/lib/db";
import { tell } from "@/lib/notify";
import { requireUserId } from "@/lib/session";

const ERROR: Record<string, string> = {
  closed: "closed",
  no_profile: "no_profile",
  too_long: "too_long",
};

/** Apply with your samepath profile: you land in the role's pipeline, and the team is told. */
export async function applyAction(formData: FormData) {
  const jobId = String(formData.get("jobId") ?? "");
  const userId = await requireUserId(`/jobs/${jobId}/application`);
  const result = await applyToJob(db(), {
    jobId,
    userId,
    note: String(formData.get("note") ?? ""),
    shareEmail: formData.get("shareEmail") === "on",
  });
  if (!result.ok) {
    if (result.reason === "not_found") redirect("/jobs");
    redirect(`/jobs/${jobId}/application?error=${ERROR[result.reason] ?? "closed"}`);
  }
  if (!result.already) {
    const title = String(formData.get("title") ?? "your role").slice(0, 100);
    const companyId = String(formData.get("companyId") ?? "");
    after(async () => {
      track("applied_on_samepath", { jobId, userId });
      // Owners and recruiters run the pipeline, so they hear about new applicants.
      const team = await db()
        .select({ userId: companyMembers.userId })
        .from(companyMembers)
        .where(
          and(
            eq(companyMembers.companyId, companyId),
            inArray(companyMembers.role, ["owner", "recruiter"]),
          ),
        );
      for (const m of team)
        await tell({
          userId: m.userId,
          type: "applicant",
          title: `New applicant for ${title}`,
          body: "They applied on samepath. Their profile is in the Applied column.",
          url: `/employers/jobs/${jobId}/pipeline?company=${companyId}`,
          dedupeKey: `applicant:${jobId}:${userId}`,
        });
    });
  }
  redirect(`/jobs/${jobId}/application?sent=1`);
}
