"use server";

import {
  addBlock,
  getProfile,
  BlockInput,
  deleteBlock,
  ProfileInput,
  updateProfile,
  getPublicSettings,
  importBlocks,
  parseResume,
  resumeText,
  RELATIONSHIP_ASKED_AS,
  removePhoto,
  removeVerification,
  savePhoto,
  requestVouch,
  requestWorkEmail,
  updatePublicSettings,
  type BlockType,
  type CardFinish,
  type FlairId,
  type DraftBlock,
  type ResumeDetails,
  fillResumeSettings,
  type Relationship,
} from "@samepath/members";
import { vouchRequestEmail, workEmailVerificationEmail } from "@samepath/email";
import { allow } from "@/lib/limits";
import { mail } from "@/lib/mail";
import { tell } from "@/lib/notify";
import { declineInvite } from "@samepath/employers";
import { processPhoto } from "@/lib/photo";
import { siteUrl } from "@/lib/urls";
import { track } from "@samepath/ops";
import { after } from "next/server";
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
    credentialUrl: text(formData, "credentialUrl"),
    sampleUrl: text(formData, "sampleUrl"),
  });
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    redirect(
      `/profile?error=${encodeURIComponent(issue?.message ?? "Check the milestone")}&field=block-${String(issue?.path[0] ?? "")}#add-block`,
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
    flair: formData.getAll("flair").map(String) as FlairId[],
  });
  if (!result.ok) {
    redirect(
      `/profile?error=${encodeURIComponent(result.message)}&field=card-${result.field}#card`,
    );
  }
  redirect("/profile?saved=card#card");
}

/** Where errors and confirmations for one block's verification land. */
const verifyBack = (blockId: string, q: string) =>
  `/profile?${q}&field=verify-${encodeURIComponent(blockId)}#block-${encodeURIComponent(blockId)}`;

async function blockFor(userId: string, blockId: string) {
  const profile = await getProfile(db(), userId);
  return profile.blocks.find((b) => b.id === blockId);
}

async function ownerName(userId: string) {
  return (await getPublicSettings(db(), userId)).displayName || "A samepath member";
}

export async function requestWorkEmailAction(formData: FormData) {
  const userId = await requireUserId("/profile");
  const blockId = text(formData, "blockId");
  if (!(await allow("verifyPerUser", userId))) {
    redirect(
      verifyBack(
        blockId,
        `error=${encodeURIComponent("That’s a lot of requests for one day. Try again tomorrow.")}`,
      ),
    );
  }
  const result = await requestWorkEmail(db(), userId, blockId, text(formData, "email"));
  if (!result.ok) redirect(verifyBack(blockId, `error=${encodeURIComponent(result.message)}`));
  const block = await blockFor(userId, blockId);
  await mail().send({
    to: result.email,
    ...workEmailVerificationEmail({
      url: `${siteUrl()}/verify/${result.token}`,
      ownerName: await ownerName(userId),
      block: { title: block?.title ?? "", org: block?.org ?? null },
      domain: result.email.split("@")[1] ?? "",
    }),
  });
  redirect(verifyBack(blockId, "saved=verify-sent"));
}

export async function requestVouchAction(formData: FormData) {
  const userId = await requireUserId("/profile");
  const blockId = text(formData, "blockId");
  if (!(await allow("verifyPerUser", userId))) {
    redirect(
      verifyBack(
        blockId,
        `error=${encodeURIComponent("That’s a lot of requests for one day. Try again tomorrow.")}`,
      ),
    );
  }
  const relationship = text(formData, "relationship");
  const result = await requestVouch(db(), userId, blockId, text(formData, "email"), relationship);
  if (!result.ok) redirect(verifyBack(blockId, `error=${encodeURIComponent(result.message)}`));
  const block = await blockFor(userId, blockId);
  await mail().send({
    to: result.email,
    ...vouchRequestEmail({
      url: `${siteUrl()}/verify/${result.token}`,
      ownerName: await ownerName(userId),
      block: { title: block?.title ?? "", org: block?.org ?? null },
      relationship: RELATIONSHIP_ASKED_AS[relationship as Relationship],
    }),
  });
  redirect(verifyBack(blockId, "saved=vouch-sent"));
}

export async function removeVerificationAction(formData: FormData) {
  const userId = await requireUserId("/profile");
  await removeVerification(db(), userId, text(formData, "id"));
  redirect(verifyBack(text(formData, "blockId"), "saved=verify-removed"));
}

export async function uploadPhotoAction(formData: FormData) {
  const userId = await requireUserId("/profile");
  const back = (q: string) => `/profile?${q}&field=card-photo#card`;
  const file = formData.get("photo");
  if (!(file instanceof File))
    redirect(back(`error=${encodeURIComponent("Choose a photo to upload.")}`));
  if (!(await allow("photoPerUser", userId))) {
    redirect(
      back(
        `error=${encodeURIComponent("That’s a lot of uploads for one day. Try again tomorrow.")}`,
      ),
    );
  }
  const result = await processPhoto(file);
  if (!result.ok) redirect(back(`error=${encodeURIComponent(result.message)}`));
  await savePhoto(db(), userId, result.image);
  redirect("/profile?saved=photo#card");
}

export async function removePhotoAction() {
  const userId = await requireUserId("/profile");
  await removePhoto(db(), userId);
  redirect("/profile?saved=photo-removed#card");
}

/** "Not interested" on an invite. The employer sees it on the role page and gets a notification. */
export async function declineInviteAction(formData: FormData) {
  const userId = await requireUserId("/profile");
  const jobId = text(formData, "jobId");
  const result = await declineInvite(db(), userId, jobId);
  if (result?.invitedBy) {
    await tell({
      userId: result.invitedBy,
      type: "invite_reply",
      title: "A candidate isn’t interested right now",
      body: `They replied to your invite for ${result.jobTitle}.`,
      url: `/employers/jobs/${jobId}/pipeline?company=${result.companyId}`,
      dedupeKey: `invite_reply:${jobId}:${userId}`,
    });
  }
  redirect("/profile?saved=declined#invitations");
}

export type ResumeReadState =
  | { status: "idle" }
  | { status: "error"; message: string }
  | {
      status: "draft";
      blocks: DraftBlock[];
      otherSkills: string[];
      details: ResumeDetails;
      skipped: string[];
      at: number;
    };

/**
 * Read an uploaded resume into draft blocks for review. Nothing is saved here and the file is
 * dropped once the text is read.
 */
export async function readResumeAction(
  _prev: ResumeReadState,
  formData: FormData,
): Promise<ResumeReadState> {
  const userId = await requireUserId("/profile");
  const file = formData.get("resume");
  if (!(file instanceof File) || file.size === 0)
    return { status: "error", message: "Choose your resume to upload." };
  if (!(await allow("resumePerUser", userId)))
    return {
      status: "error",
      message: "That’s a lot of uploads for one day. Try again tomorrow.",
    };
  const text = await resumeText(new Uint8Array(await file.arrayBuffer()));
  if (!text.ok) return { status: "error", message: text.message };
  const draft = parseResume(text.text);
  // Counts only, never resume content.
  after(() => track("resume_read", { userId, blocks: draft.blocks.length }));
  if (draft.blocks.length === 0)
    return {
      status: "error",
      message:
        "We couldn’t find jobs, projects or education in that file. You can add milestones by hand below.",
    };
  return { status: "draft", ...draft, at: Date.now() };
}

export type ResumeImportState = { index: number; field: string; message: string } | null;

/** Save the blocks the member kept from the review. */
export async function importResumeAction(
  _prev: ResumeImportState,
  formData: FormData,
): Promise<ResumeImportState> {
  const userId = await requireUserId("/profile");
  const count = Math.min(Number(text(formData, "count")) || 0, 20);
  const kept: { index: number; block: BlockInput }[] = [];
  for (let i = 0; i < count; i++) {
    if (formData.get(`keep-${i}`) !== "on") continue;
    kept.push({
      index: i,
      block: {
        type: (text(formData, `type-${i}`) || "experience") as BlockType,
        title: text(formData, `title-${i}`),
        org: text(formData, `org-${i}`),
        start: text(formData, `start-${i}`),
        end: text(formData, `end-${i}`),
        outcomes: text(formData, `outcomes-${i}`),
        skills: text(formData, `skills-${i}`),
      },
    });
  }
  if (kept.length === 0)
    return { index: -1, field: "", message: "Tick at least one milestone to add, or start over." };
  const result = await importBlocks(
    db(),
    userId,
    kept.map((k) => k.block),
  );
  if (!result.ok)
    return {
      index: kept[result.index]?.index ?? -1,
      field: result.field,
      message: result.message,
    };
  if (formData.get("use-details") === "on") {
    try {
      await fillResumeSettings(db(), userId, {
        name: text(formData, "d-name"),
        summary: text(formData, "d-summary"),
        email: text(formData, "d-email"),
        phone: text(formData, "d-phone"),
        languages: text(formData, "d-languages"),
        links: text(formData, "d-links")
          .split("\n")
          .map((l) => l.trim())
          .filter(Boolean),
      });
    } catch {
      // A detail too long for the resume isn't worth losing the Milestones over; they can fix it there.
    }
  }
  after(() => track("resume_imported", { userId, added: result.added, skipped: result.skipped }));
  redirect(`/profile?saved=imported#blocks`);
}
