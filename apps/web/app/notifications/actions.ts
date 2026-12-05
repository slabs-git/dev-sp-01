"use server";

import {
  getNotificationPrefs,
  markRead,
  NOTIFICATION_TYPES,
  setMutedTypes,
  type NotificationType,
} from "@samepath/members";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { requireUserId } from "@/lib/session";

export async function markAllReadAction() {
  const userId = await requireUserId("/notifications");
  await markRead(db(), userId);
  redirect("/notifications");
}

/** Save which types send push. Unchecked boxes are muted. */
export async function savePrefsAction(formData: FormData) {
  const userId = await requireUserId("/notifications");
  const on = new Set(formData.getAll("type").map(String));
  // Only the types the form showed can be muted by leaving them unticked.
  const shown = new Set(formData.getAll("shown").map(String));
  const prefs = await getNotificationPrefs(db(), userId);
  const muted = Object.keys(NOTIFICATION_TYPES).filter((t) =>
    shown.has(t) ? !on.has(t) : prefs.muted.includes(t as NotificationType),
  );
  await setMutedTypes(db(), userId, muted);
  redirect("/notifications?saved=1#settings");
}
