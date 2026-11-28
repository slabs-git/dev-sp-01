"use server";

import { unsubscribeSearch, verifyUnsubscribe } from "@samepath/members";
import { redirect } from "next/navigation";
import { alertsSecret } from "@/lib/alerts";
import { db } from "@/lib/db";

export async function confirmUnsubscribe(formData: FormData) {
  const id = String(formData.get("id") ?? "");
  const sig = String(formData.get("sig") ?? "");
  if (!verifyUnsubscribe(id, sig, alertsSecret())) redirect("/alerts/unsubscribe?status=invalid");
  await unsubscribeSearch(db(), id);
  redirect("/alerts/unsubscribe?status=done");
}
