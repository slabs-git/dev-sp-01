"use server";

import {
  declineInvite,
  setContactShared,
  replyInterested,
  sendCandidateMessage,
  type MessageNotice,
} from "@samepath/employers";
import { newMessageEmail } from "@samepath/email";
import { track } from "@samepath/ops";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { allow } from "@/lib/limits";
import { mail } from "@/lib/mail";
import { tell } from "@/lib/notify";
import { requireUserId } from "@/lib/session";
import { siteUrl } from "@/lib/urls";

const text = (f: FormData, k: string) => String(f.get(k) ?? "");
const enc = encodeURIComponent;

/** Tell the teammates following a conversation that the candidate wrote. */
async function tellTeam(notice: MessageNotice, title: string) {
  const path = `/employers/jobs/${notice.jobId}/candidates/${notice.candidateId}?company=${notice.companyId}#conversation`;
  for (const person of notice.team) {
    await tell({
      userId: person.userId,
      type: "invite_reply",
      title,
      body: notice.jobTitle,
      url: path,
    });
    if (notice.email) {
      await mail().send({
        to: person.email,
        ...newMessageEmail({
          url: `${siteUrl()}${path}`,
          senderName: notice.candidateName,
          jobTitle: notice.jobTitle,
          body: notice.body,
          toCandidate: false,
          settingsUrl: `${siteUrl()}/notifications#settings`,
        }),
      });
    }
  }
}

/** "I'm interested": opens a conversation with the employer, with an optional first message. */
export async function interestedAction(formData: FormData) {
  const userId = await requireUserId("/profile");
  const jobId = text(formData, "jobId");
  const inviteId = text(formData, "inviteId");
  const back = (q: string) =>
    /^[0-9a-f-]{36}$/i.test(inviteId)
      ? `/invitations/${inviteId}?${q}`
      : `/profile?${q}#invitations`;
  if (!(await allow("messagePerUser", userId)))
    redirect(back(`error=${enc("That’s a lot of messages. Try again in a little while.")}`));
  const result = await replyInterested(db(), userId, jobId, text(formData, "body"));
  if (!result.ok) redirect(back(`error=${enc(result.message)}`));
  await tellTeam(result, `${result.candidateName} is interested`);
  await track("message_sent", { userId, jobId, from: "candidate", first: true });
  redirect(`/invitations/${result.inviteId}?done=interested`);
}

export async function sendReplyAction(formData: FormData) {
  const userId = await requireUserId("/profile");
  const inviteId = text(formData, "inviteId");
  const back = (q: string) => `/invitations/${enc(inviteId)}?${q}#reply`;
  if (!(await allow("messagePerUser", userId)))
    redirect(back(`error=${enc("That’s a lot of messages. Try again in a little while.")}`));
  const result = await sendCandidateMessage(db(), {
    userId,
    inviteId,
    body: text(formData, "body"),
  });
  if (!result.ok) redirect(back(`error=${enc(result.message)}`));
  await tellTeam(result, `${result.candidateName} replied`);
  await track("message_sent", { userId, jobId: result.jobId, from: "candidate" });
  redirect(back("done=sent"));
}

/** "Not interested", from the invitation page: declines, or ends an open conversation. */
export async function notInterestedAction(formData: FormData) {
  const userId = await requireUserId("/profile");
  const jobId = text(formData, "jobId");
  const inviteId = text(formData, "inviteId");
  const result = await declineInvite(db(), userId, jobId, new Date(), text(formData, "reason"));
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
  redirect(
    /^[0-9a-f-]{36}$/i.test(inviteId)
      ? `/invitations/${inviteId}?done=declined`
      : "/profile?saved=declined#invitations",
  );
}

/** Share (or stop sharing) the candidate's email address with the employer. */
export async function shareContactAction(formData: FormData) {
  const userId = await requireUserId("/profile");
  const inviteId = text(formData, "inviteId");
  const share = text(formData, "share") === "1";
  const result = await setContactShared(db(), userId, inviteId, share);
  const back = `/invitations/${enc(inviteId)}`;
  if (!result.ok) redirect(`${back}?error=${enc(result.message)}`);
  if (share && result.invitedBy) {
    await tell({
      userId: result.invitedBy,
      type: "invite_reply",
      title: "A candidate shared their email with you",
      body: result.jobTitle,
      url: `/employers/jobs/${result.jobId}/candidates/${userId}?company=${result.companyId}#conversation`,
    });
  }
  redirect(`${back}?done=${share ? "shared" : "unshared"}`);
}
