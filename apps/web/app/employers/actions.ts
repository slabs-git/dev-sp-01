"use server";

import {
  createPromotion,
  setPromotionPaused,
  confirmListing,
  inviteCandidate,
  isMember,
  PostInput,
  postJob,
  removeListing,
} from "@samepath/employers";
import { inviteToApplyEmail } from "@samepath/email";
import { mail } from "@/lib/mail";
import { tell } from "@/lib/notify";
import { siteUrl } from "@/lib/urls";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { track } from "@samepath/ops";
import { db } from "@/lib/db";
import { allow } from "@/lib/limits";
import { requireUserId } from "@/lib/session";

const text = (f: FormData, k: string) => String(f.get(k) ?? "");

async function memberOf(formData: FormData): Promise<string> {
  const companyId = text(formData, "companyId");
  const userId = await requireUserId("/employers/dashboard");
  if (!(await isMember(db(), userId, companyId))) redirect("/employers/claim");
  return companyId;
}

export async function confirmListingAction(formData: FormData) {
  const companyId = await memberOf(formData);
  await confirmListing(db(), companyId, text(formData, "jobId"));
  redirect(`/employers/dashboard?company=${companyId}&done=confirmed`);
}

export async function removeListingAction(formData: FormData) {
  const companyId = await memberOf(formData);
  await removeListing(
    db(),
    companyId,
    text(formData, "jobId"),
    text(formData, "reason") || "Removed by employer",
  );
  redirect(`/employers/dashboard?company=${companyId}&done=removed`);
}

const FIELDS = [
  "title",
  "location",
  "remoteType",
  "employmentType",
  "salaryMin",
  "salaryMax",
  "salaryPeriod",
  "description",
  "applyUrl",
] as const;

export async function postJobAction(formData: FormData) {
  const companyId = await memberOf(formData);
  const input = Object.fromEntries(FIELDS.map((k) => [k, text(formData, k)]));
  const parsed = PostInput.safeParse(input);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    // Keep what they typed (minus the long description, which can exceed URL limits) so they don't start over.
    const keep = new URLSearchParams({
      company: companyId,
      error: issue?.message ?? "Check the form",
      field: String(issue?.path[0] ?? ""),
    });
    for (const k of FIELDS) if (k !== "description" && input[k]) keep.set(k, input[k]);
    redirect(`/employers/post?${keep.toString()}`);
  }
  if (!(await allow("postPerCompany", companyId))) {
    redirect(
      `/employers/post?company=${companyId}&error=${encodeURIComponent("You’ve posted a lot of jobs today. Try again tomorrow, or contact us to raise the limit.")}`,
    );
  }
  const jobId = await postJob(db(), companyId, parsed.data);
  after(() => track("job_posted", { jobId, companyId }));
  redirect(`/employers/dashboard?company=${companyId}&done=posted`);
}

export async function inviteCandidateAction(formData: FormData) {
  const companyId = await memberOf(formData);
  const userId = await requireUserId("/employers/dashboard");
  const jobId = text(formData, "jobId");
  const back = (q: string) =>
    `/employers/jobs/${encodeURIComponent(jobId)}?company=${companyId}&${q}#candidates`;
  if (!(await allow("invitePerCompany", companyId))) {
    redirect(
      back(
        `error=${encodeURIComponent("That’s the daily limit for invites. Try again tomorrow.")}`,
      ),
    );
  }
  const result = await inviteCandidate(db(), {
    companyId,
    jobId,
    userId: text(formData, "userId"),
    invitedBy: userId,
    note: text(formData, "note"),
  });
  if (!result.ok) redirect(back(`error=${encodeURIComponent(result.message)}`));
  await mail().send({
    to: result.email,
    ...inviteToApplyEmail({
      url: `${siteUrl()}/jobs/${jobId}`,
      firstName: result.firstName,
      companyName: result.companyName,
      jobTitle: result.jobTitle,
      note: text(formData, "note").trim() || null,
      profileUrl: `${siteUrl()}/profile`,
    }),
  });
  await tell({
    userId: text(formData, "userId"),
    type: "invite",
    title: `${result.companyName} invited you to apply`,
    body: result.jobTitle,
    url: "/profile#invitations",
    dedupeKey: `invite:${jobId}`,
  });
  after(() => track("candidate_invited", { userId, companyId, jobId }));
  redirect(back("done=invited"));
}

export async function createPromotionAction(formData: FormData) {
  const companyId = await memberOf(formData);
  const userId = await requireUserId("/employers/promote");
  const result = await createPromotion(db(), companyId, userId, {
    jobId: text(formData, "jobId"),
    headline: text(formData, "headline"),
    pitch: text(formData, "pitch"),
    days: text(formData, "days"),
  });
  if (!result.ok) {
    redirect(
      `/employers/promote?company=${companyId}&error=${encodeURIComponent(result.message)}&field=${result.field}`,
    );
  }
  redirect(`/employers/promote?company=${companyId}&done=submitted`);
}

export async function togglePromotionAction(formData: FormData) {
  const companyId = await memberOf(formData);
  const pause = text(formData, "pause") === "1";
  await setPromotionPaused(db(), companyId, text(formData, "id"), pause);
  redirect(`/employers/promote?company=${companyId}&done=${pause ? "paused" : "resumed"}`);
}
