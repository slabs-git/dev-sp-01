"use server";

import { getProfile, saveResumeSettings } from "@samepath/members";
import { track } from "@samepath/ops";
import { after } from "next/server";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { requireUserId } from "@/lib/session";

const text = (f: FormData, k: string) => String(f.get(k) ?? "");

/** Save what the resume shows: summary, contact lines, links and which Milestones are on it. */
export async function saveResumeAction(formData: FormData): Promise<void> {
  const userId = await requireUserId("/profile/resume");
  const shown = new Set(formData.getAll("show").map(String));
  const ids = (await getProfile(db(), userId)).blocks.map((b) => b.id);
  try {
    await saveResumeSettings(db(), userId, {
      name: text(formData, "name"),
      summary: text(formData, "summary"),
      email: text(formData, "email"),
      phone: text(formData, "phone"),
      location: text(formData, "location"),
      languages: text(formData, "languages"),
      links: text(formData, "links"),
      hiddenBlockIds: ids.filter((id) => !shown.has(id)),
    });
  } catch {
    redirect("/profile/resume?error=1#resume-settings");
  }
  after(() => track("resume_settings_saved", { userId }));
  redirect("/profile/resume?saved=1");
}
