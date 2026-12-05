"use server";

import { AlertFrequency, deleteSavedSearch, setAlertFrequency } from "@samepath/members";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { requireUserId } from "@/lib/session";

export async function updateFrequencyAction(formData: FormData) {
  const userId = await requireUserId("/saved?tab=searches");
  const frequency = AlertFrequency.safeParse(formData.get("frequency"));
  if (frequency.success)
    await setAlertFrequency(db(), userId, String(formData.get("id") ?? ""), frequency.data);
  redirect("/saved?tab=searches&saved=updated");
}

export async function deleteSearchAction(formData: FormData) {
  const userId = await requireUserId("/saved?tab=searches");
  await deleteSavedSearch(db(), userId, String(formData.get("id") ?? ""));
  redirect("/saved?tab=searches&saved=deleted");
}
