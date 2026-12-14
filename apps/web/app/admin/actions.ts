"use server";

import {
  approvePost,
  RejectNote,
  rejectPost,
  removeJob,
  resolveReport,
  restoreJob,
  setSourceEnabled,
} from "@samepath/admin";
import { approvePhoto, takeDownPhoto } from "@samepath/members";
import { reviewPromotion } from "@samepath/employers";
import { redirect } from "next/navigation";
import { tell } from "@/lib/notify";
import { requireAdmin } from "@/lib/admin";
import { refundPromotion } from "@/lib/billing";
import { db } from "@/lib/db";

const text = (f: FormData, k: string) => String(f.get(k) ?? "");
const back = (tab: string, done: string) => redirect(`/admin?tab=${tab}&done=${done}`);

export async function approveAction(formData: FormData) {
  await requireAdmin();
  await approvePost(db(), text(formData, "jobId"));
  back("review", "approved");
}

export async function rejectAction(formData: FormData) {
  await requireAdmin();
  const note = RejectNote.safeParse(text(formData, "note"));
  if (!note.success)
    redirect(
      `/admin?tab=review&error=${encodeURIComponent(note.error.issues[0]?.message ?? "Add a note")}`,
    );
  await rejectPost(db(), text(formData, "jobId"), note.data);
  back("review", "rejected");
}

export async function resolveReportAction(formData: FormData) {
  const adminId = await requireAdmin();
  const action = text(formData, "action") === "remove" ? "remove" : "dismiss";
  await resolveReport(db(), text(formData, "reportId"), action, adminId);
  back("reports", action === "remove" ? "removed" : "dismissed");
}

export async function toggleSourceAction(formData: FormData) {
  await requireAdmin();
  await setSourceEnabled(db(), text(formData, "sourceId"), text(formData, "enable") === "1");
  back("sources", "updated");
}

export async function removeJobAction(formData: FormData) {
  await requireAdmin();
  await removeJob(db(), text(formData, "jobId"), text(formData, "reason") || "Removed by admin");
  back(text(formData, "tab") || "removed", "removed");
}

export async function restoreJobAction(formData: FormData) {
  await requireAdmin();
  await restoreJob(db(), text(formData, "jobId"));
  back("removed", "restored");
}

export async function approvePhotoAction(formData: FormData) {
  await requireAdmin();
  await approvePhoto(db(), text(formData, "userId"), text(formData, "version"));
  back("photos", "photo-ok");
}

export async function takeDownPhotoAction(formData: FormData) {
  await requireAdmin();
  const reason = text(formData, "reason");
  const detail = text(formData, "detail").trim();
  const userId = text(formData, "userId");
  if (await takeDownPhoto(db(), userId, detail ? `${reason} ${detail}` : reason)) {
    await tell({
      userId,
      type: "account",
      title: "We took down your profile photo",
      body: reason,
      url: "/profile#card",
    });
  }
  back("photos", "photo-removed");
}

export async function reviewPromotionAction(formData: FormData) {
  await requireAdmin();
  const decision = text(formData, "decision") === "approve" ? "approve" : "reject";
  const note = text(formData, "note");
  if (decision === "reject" && note.trim().length < 5) {
    redirect(
      `/admin?tab=promotions&error=${encodeURIComponent("Add a short note so the employer knows what to change")}`,
    );
  }
  const id = text(formData, "id");
  const reviewed = await reviewPromotion(db(), id, decision, note);
  // A promotion we turn down is refunded in full, straight away.
  const refunded = reviewed && decision === "reject" ? await refundPromotion(id) : false;
  back(
    "promotions",
    decision === "approve" ? "promo-approved" : refunded ? "promo-refunded" : "promo-rejected",
  );
}
