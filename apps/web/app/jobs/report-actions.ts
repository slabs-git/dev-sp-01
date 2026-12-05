"use server";

import { fileReport, ReportInput } from "@samepath/admin";
import { track } from "@samepath/ops";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { db } from "@/lib/db";
import { allow, requestIp } from "@/lib/limits";
import { safeRedirect } from "@/lib/safe-redirect";
import { currentUserId } from "@/lib/session";

/** "Report this job": anyone can report, signed in or not; rate limited per IP. */
export async function reportJobAction(formData: FormData) {
  const back = safeRedirect(formData.get("back"), "/jobs");
  const jobId = String(formData.get("jobId") ?? "");
  const input = ReportInput.safeParse({
    reason: formData.get("reason"),
    details: String(formData.get("details") ?? ""),
  });
  if (!input.success) redirect(`${back}?report=invalid#report`);
  if (!(await allow("reportPerIp", await requestIp()))) redirect(`${back}?report=throttled#report`);
  const userId = await currentUserId();
  if (await fileReport(db(), jobId, input.data, userId))
    after(() => track("job_reported", { jobId, reason: input.data.reason }));
  redirect(`${back}?report=sent#report`);
}
