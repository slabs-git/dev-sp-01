"use server";

import { AlertFrequency, saveJob, saveSearch, unsaveJob } from "@samepath/members";
import { parseSearchParams } from "@samepath/search";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { track } from "@samepath/ops";
import { db } from "@/lib/db";
import { allow } from "@/lib/limits";
import { safeRedirect } from "@/lib/safe-redirect";
import { requireUserId } from "@/lib/session";

/** Save or unsave a job, then return to the page the button was on. */
export async function toggleSaveJob(formData: FormData) {
  const back = safeRedirect(formData.get("back"), "/saved");
  const userId = await requireUserId(back);
  const jobId = String(formData.get("jobId") ?? "");
  if (formData.get("saved") === "1") await unsaveJob(db(), userId, jobId);
  else if (await saveJob(db(), userId, jobId)) after(() => track("job_saved", { jobId, userId }));
  revalidatePath("/saved");
  redirect(back);
}

/** Save the current search with an alert frequency. */
export async function saveSearchAction(formData: FormData) {
  const query = String(formData.get("query") ?? "");
  const back = safeRedirect(`/jobs${query}`, "/jobs");
  const userId = await requireUserId(back);
  const frequency = AlertFrequency.catch("weekly").parse(formData.get("frequency"));
  if (!(await allow("saveSearchPerUser", userId))) redirect("/saved?tab=searches&error=throttled");
  const params = parseSearchParams(new URLSearchParams(query.replace(/^\?/, "")));
  const result = await saveSearch(db(), userId, params, frequency);
  if (!result.ok) redirect("/saved?tab=searches&error=limit");
  if (result.created) after(() => track("search_saved", { frequency, userId }));
  redirect(`/saved?tab=searches&saved=${result.created ? "new" : "updated"}`);
}
