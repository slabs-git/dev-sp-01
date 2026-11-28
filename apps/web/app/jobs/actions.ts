"use server";

import { AlertFrequency, saveJob, saveSearch, unsaveJob } from "@samepath/members";
import { parseSearchParams } from "@samepath/search";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { safeRedirect } from "@/lib/safe-redirect";
import { requireUserId } from "@/lib/session";

/** Save or unsave a job, then return to the page the button was on. */
export async function toggleSaveJob(formData: FormData) {
  const back = safeRedirect(formData.get("back"), "/saved");
  const userId = await requireUserId(back);
  const jobId = String(formData.get("jobId") ?? "");
  if (formData.get("saved") === "1") await unsaveJob(db(), userId, jobId);
  else await saveJob(db(), userId, jobId);
  revalidatePath("/saved");
  redirect(back);
}

/** Save the current search with an alert frequency. */
export async function saveSearchAction(formData: FormData) {
  const query = String(formData.get("query") ?? "");
  const back = safeRedirect(`/jobs${query}`, "/jobs");
  const userId = await requireUserId(back);
  const frequency = AlertFrequency.catch("weekly").parse(formData.get("frequency"));
  const params = parseSearchParams(new URLSearchParams(query.replace(/^\?/, "")));
  const result = await saveSearch(db(), userId, params, frequency);
  if (!result.ok) redirect("/saved?tab=searches&error=limit");
  redirect(`/saved?tab=searches&saved=${result.created ? "new" : "updated"}`);
}
