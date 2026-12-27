"use server";

import {
  AnswersInput,
  ApplicationNote,
  ApplicationStage,
  markApplied,
  removeApplication,
  setAnswers,
  setApplicationNote,
  setInterviewDay,
  updateApplication,
} from "@samepath/members";
import { track } from "@samepath/ops";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { db } from "@/lib/db";
import { safeRedirect } from "@/lib/safe-redirect";
import { requireUserId } from "@/lib/session";

const TRACKER = "/saved?tab=applications";

/** "I applied": start tracking a job at the Applied stage, then return to the page it was on. */
export async function markAppliedAction(formData: FormData) {
  const back = safeRedirect(formData.get("back"), TRACKER);
  const userId = await requireUserId(back);
  const jobId = String(formData.get("jobId") ?? "");
  if (await markApplied(db(), userId, jobId))
    after(() => track("application_tracked", { jobId, userId }));
  revalidatePath("/saved");
  redirect(back);
}

/** Move a tracked application to another stage, and save its note when the form has one. */
export async function updateApplicationAction(formData: FormData) {
  const back = safeRedirect(formData.get("back"), TRACKER);
  const userId = await requireUserId(back);
  const jobId = String(formData.get("jobId") ?? "");
  const stage = ApplicationStage.safeParse(formData.get("stage"));
  const note = formData.has("note")
    ? ApplicationNote.safeParse(String(formData.get("note") ?? ""))
    : undefined;
  if (stage.success && (!note || note.success)) {
    await updateApplication(db(), userId, jobId, {
      stage: stage.data,
      ...(note?.success ? { note: note.data } : {}),
    });
    after(() => track("application_stage_changed", { jobId, stage: stage.data, userId }));
  }
  revalidatePath("/saved");
  redirect(back);
}

/** Save, change or clear the private note on a tracked application. */
export async function saveApplicationNoteAction(formData: FormData) {
  const back = safeRedirect(formData.get("back"), TRACKER);
  const userId = await requireUserId(back);
  const jobId = String(formData.get("jobId") ?? "");
  const note = ApplicationNote.safeParse(String(formData.get("note") ?? ""));
  if (note.success && (await setApplicationNote(db(), userId, jobId, note.data)))
    after(() => track("application_note_saved", { jobId, cleared: note.data === null, userId }));
  revalidatePath("/saved");
  redirect(back);
}

/** Stop tracking a job. The Apply click stays counted for the employer. */
export async function removeApplicationAction(formData: FormData) {
  const back = safeRedirect(formData.get("back"), TRACKER);
  const userId = await requireUserId(back);
  await removeApplication(db(), userId, String(formData.get("jobId") ?? ""));
  revalidatePath("/saved");
  redirect(back);
}

/** Save the answers you reuse in employer application forms (all of them at once). */
export async function saveAnswersAction(formData: FormData) {
  const userId = await requireUserId(`${TRACKER}#answers`);
  const raw: Record<string, string> = {};
  for (const [key, value] of formData) {
    if (key.startsWith("answer-") && typeof value === "string") raw[key.slice(7)] = value;
  }
  const parsed = AnswersInput.safeParse(raw);
  if (!parsed.success) redirect(`${TRACKER}&saved=answers-too-long#answers`);
  const saved = await setAnswers(db(), userId, parsed.data);
  after(() => track("application_answers_saved", { count: Object.keys(saved).length, userId }));
  revalidatePath("/saved");
  revalidatePath("/jobs/[id]/[slug]", "page");
  redirect(`${TRACKER}&saved=answers#answers`);
}

/** Note, change or clear the day of the next interview on a tracked application. */
export async function saveInterviewDayAction(formData: FormData) {
  const back = safeRedirect(formData.get("back"), TRACKER);
  const userId = await requireUserId(back);
  const jobId = String(formData.get("jobId") ?? "");
  const day = formData.has("clear") ? "" : String(formData.get("day") ?? "").trim();
  await setInterviewDay(db(), userId, jobId, day || null);
  revalidatePath("/saved");
  redirect(back);
}
