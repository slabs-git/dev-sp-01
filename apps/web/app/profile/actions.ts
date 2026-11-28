"use server";

import {
  addBlock,
  BlockInput,
  deleteBlock,
  ProfileInput,
  updateProfile,
  updatePublicSettings,
  type CardFinish,
} from "@samepath/members";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { requireUserId } from "@/lib/session";

const text = (f: FormData, k: string) => String(f.get(k) ?? "");

export async function updateProfileAction(formData: FormData) {
  const userId = await requireUserId("/profile");
  const parsed = ProfileInput.safeParse({
    headline: text(formData, "headline"),
    targetTitles: text(formData, "targetTitles"),
    salaryFloor: text(formData, "salaryFloor"),
    locations: text(formData, "locations"),
    remotePref: text(formData, "remotePref") || "unknown",
    visibleToRecruiters: formData.get("visibleToRecruiters") === "on",
  });
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    redirect(
      `/profile?error=${encodeURIComponent(issue?.message ?? "Check the highlighted fields")}&field=${String(issue?.path[0] ?? "")}#preferences`,
    );
  }
  await updateProfile(db(), userId, parsed.data);
  redirect("/profile?saved=preferences#preferences");
}

export async function addBlockAction(formData: FormData) {
  const userId = await requireUserId("/profile");
  const parsed = BlockInput.safeParse({
    type: text(formData, "type") || "experience",
    title: text(formData, "title"),
    org: text(formData, "org"),
    start: text(formData, "start"),
    end: text(formData, "end"),
    outcomes: text(formData, "outcomes"),
    skills: text(formData, "skills"),
  });
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    redirect(
      `/profile?error=${encodeURIComponent(issue?.message ?? "Check the block")}&field=block-${String(issue?.path[0] ?? "")}#add-block`,
    );
  }
  await addBlock(db(), userId, parsed.data);
  redirect("/profile?saved=block#blocks");
}

export async function deleteBlockAction(formData: FormData) {
  const userId = await requireUserId("/profile");
  await deleteBlock(db(), userId, text(formData, "id"));
  redirect("/profile?saved=deleted#blocks");
}

export async function updateCardAction(formData: FormData) {
  const userId = await requireUserId("/profile");
  const finish = text(formData, "cardFinish");
  const result = await updatePublicSettings(db(), userId, {
    isPublic: formData.get("isPublic") === "on",
    handle: text(formData, "handle"),
    displayName: text(formData, "displayName"),
    isIndexable: formData.get("isIndexable") === "on",
    ...(finish ? { cardFinish: finish as CardFinish } : {}),
  });
  if (!result.ok) {
    redirect(
      `/profile?error=${encodeURIComponent(result.message)}&field=card-${result.field}#card`,
    );
  }
  redirect("/profile?saved=card#card");
}
