"use server";

import { answerVerification, getVerificationRequest } from "@samepath/members";
import { tell } from "@/lib/notify";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";

/** Confirm or decline from an emailed link. The token is the proof; no account is needed. */
export async function answerAction(formData: FormData) {
  const token = String(formData.get("token") ?? "");
  const answer = formData.get("answer") === "confirm" ? "confirm" : "decline";
  const before = await getVerificationRequest(db(), token);
  const status = await answerVerification(db(), token, answer);
  if (before?.status === "open" && status === "confirmed") {
    const what = before.block.org
      ? `${before.block.title} at ${before.block.org}`
      : before.block.title;
    await tell({
      userId: before.ownerId,
      type: "verification",
      title: before.kind === "vouch" ? `Someone vouched for ${what}` : `${what} is verified`,
      body:
        before.kind === "vouch"
          ? "It shows on your card now."
          : `Confirmed with a ${before.domain ?? "work"} email.`,
      url: "/profile#card",
    });
  }
  redirect(`/verify/${encodeURIComponent(token)}`);
}
