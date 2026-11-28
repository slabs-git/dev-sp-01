"use server";

import { answerVerification } from "@samepath/members";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";

/** Confirm or decline from an emailed link. The token is the proof; no account is needed. */
export async function answerAction(formData: FormData) {
  const token = String(formData.get("token") ?? "");
  const answer = formData.get("answer") === "confirm" ? "confirm" : "decline";
  await answerVerification(db(), token, answer);
  redirect(`/verify/${encodeURIComponent(token)}`);
}
