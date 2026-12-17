"use server";

import {
  addCandidateNote,
  clearOutcome,
  deleteTalentSearch,
  deleteTemplate,
  fillTemplate,
  parseTalentFilters,
  recordOutcome,
  saveTalentSearch,
  saveTemplate,
  setCompanyAbout,
  templateBody,
  canManage,
  cancelUnpaidPromotion,
  companyPromotions,
  createPromotion,
  setPromotionPaused,
  confirmListing,
  inviteCandidate,
  inviteTeammate,
  jobAccess,
  jobTeam,
  moveCandidate,
  applicantUpdate,
  setMustHaves,
  setSkillsFirst,
  PostInput,
  postJob,
  removeCollaborator,
  removeFromPipeline,
  removeListing,
  removeTeammate,
  revokeTeamInvite,
  sendEmployerMessage,
  setCandidateVote,
  shortlistCandidate,
  STAGE_LABEL,
  isStage,
  TEAM_INVITE_DAYS,
  teamRole,
  type JobAccess,
} from "@samepath/employers";
import { jobInvites, users } from "@samepath/db";
import { linkRole, planningAccess, syncNeedFromRole } from "@samepath/planning";
import { inviteToApplyEmail, newMessageEmail, teamInviteEmail } from "@samepath/email";
import { eq } from "drizzle-orm";
import { mail } from "@/lib/mail";
import { tell } from "@/lib/notify";
import { siteUrl } from "@/lib/urls";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { track } from "@samepath/ops";
import { billingOn, promotionCheckoutUrl, requireCompanyFeature } from "@/lib/billing";
import { db } from "@/lib/db";
import { allow } from "@/lib/limits";
import { currentUser, requireUserId } from "@/lib/session";

const text = (f: FormData, k: string) => String(f.get(k) ?? "");
const enc = encodeURIComponent;

/** The company named in the form, for someone who runs its hiring (an owner or recruiter). */
/** Candidate search, shortlists and invites need Hire or Workforce once billing is on. */
async function withCandidates(companyId: string, back: string) {
  await requireCompanyFeature(companyId, "candidates", back);
}

async function memberOf(formData: FormData): Promise<string> {
  const companyId = text(formData, "companyId");
  const userId = await requireUserId("/employers/dashboard");
  const role = await teamRole(db(), userId, companyId);
  if (!role) redirect("/employers/claim");
  if (!canManage(role)) redirect(`/employers/dashboard?company=${companyId}`);
  return companyId;
}

/** The role named in the form, for someone allowed to at least review it. */
async function onJob(
  formData: FormData,
  need: JobAccess,
): Promise<{ companyId: string; jobId: string; userId: string }> {
  const companyId = text(formData, "companyId");
  const jobId = text(formData, "jobId");
  const userId = await requireUserId("/employers/dashboard");
  const access = await jobAccess(db(), userId, companyId, jobId);
  if (!access) redirect("/employers/dashboard");
  if (need === "manage" && access !== "manage")
    redirect(`/employers/jobs/${enc(jobId)}/pipeline?company=${companyId}`);
  return { companyId, jobId, userId };
}

const rolePath = (jobId: string, companyId: string, q = "") =>
  `/employers/jobs/${enc(jobId)}?company=${companyId}${q ? `&${q}` : ""}#candidates`;
const pipelinePath = (jobId: string, companyId: string, q = "") =>
  `/employers/jobs/${enc(jobId)}/pipeline?company=${companyId}${q ? `&${q}` : ""}`;
const candidatePath = (jobId: string, companyId: string, userId: string, q = "", hash = "") =>
  `/employers/jobs/${enc(jobId)}/candidates/${enc(userId)}?company=${companyId}${q ? `&${q}` : ""}${hash}`;

/** Where a pipeline action came from, so it can go back there. */
const backTo = (formData: FormData, jobId: string, companyId: string, q: string, hash = "") => {
  const from = text(formData, "from");
  const candidateId = text(formData, "userId");
  if (from === "search") {
    const query = new URLSearchParams(text(formData, "query"));
    query.delete("company");
    return `/employers/candidates?company=${companyId}&${query.toString()}&${q}`;
  }
  if (from === "tracker") {
    const query = new URLSearchParams(text(formData, "query"));
    query.delete("company");
    for (const k of ["done", "to", "error"]) query.delete(k);
    const rest = query.toString();
    return `/employers/pipeline?company=${companyId}${rest ? `&${rest}` : ""}&${q}`;
  }
  if (from === "applicants") {
    const query = new URLSearchParams(text(formData, "query"));
    for (const k of ["company", "done", "to", "error"]) query.delete(k);
    const rest = query.toString();
    return `/employers/applicants?company=${companyId}${rest ? `&${rest}` : ""}&${q}`;
  }
  return from === "candidate"
    ? candidatePath(jobId, companyId, candidateId, q, hash)
    : from === "pipeline"
      ? pipelinePath(jobId, companyId, q)
      : rolePath(jobId, companyId, q);
};

const displayName = async (userId: string) => {
  const [u] = await db()
    .select({ name: users.name, email: users.email })
    .from(users)
    .where(eq(users.id, userId));
  return u?.name?.trim() || u?.email.split("@")[0] || "A teammate";
};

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
  "applyMethod",
  "applyUrl",
  "mustHaveSkills",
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
    if (text(formData, "needId")) keep.set("need", text(formData, "needId"));
    redirect(`/employers/post?${keep.toString()}`);
  }
  if (!(await allow("postPerCompany", companyId))) {
    redirect(
      `/employers/post?company=${companyId}&error=${encodeURIComponent("You’ve posted a lot of jobs today. Try again tomorrow, or contact us to raise the limit.")}`,
    );
  }
  const jobId = await postJob(db(), companyId, parsed.data);
  after(() => track("job_posted", { jobId, companyId }));
  const needId = text(formData, "needId");
  if (needId) {
    const access = await planningAccess(db(), await requireUserId("/employers/post"), companyId);
    if (access && (await linkRole(db(), access, needId, jobId)).ok)
      redirect(`/employers/needs/${enc(needId)}?company=${companyId}&done=linked`);
  }
  redirect(`/employers/dashboard?company=${companyId}&done=posted`);
}

export async function inviteCandidateAction(formData: FormData) {
  const companyId = await memberOf(formData);
  await withCandidates(companyId, "/employers/candidates");
  const userId = await requireUserId("/employers/dashboard");
  const jobId = text(formData, "jobId");
  const back = (q: string) => backTo(formData, jobId, companyId, q);
  if (!(await allow("invitePerCompany", companyId))) {
    redirect(
      back(
        `error=${encodeURIComponent("That’s the daily limit for invites. Try again tomorrow.")}`,
      ),
    );
  }
  // A typed note wins; otherwise the chosen template, filled in for this person and role.
  const typed = text(formData, "note").trim();
  const template = typed ? null : await templateBody(db(), companyId, text(formData, "templateId"));
  const result = await inviteCandidate(db(), {
    companyId,
    jobId,
    userId: text(formData, "userId"),
    invitedBy: userId,
    note: typed,
  });
  if (!result.ok) redirect(back(`error=${encodeURIComponent(result.message)}`));
  const note = template
    ? fillTemplate(template, {
        firstName: result.firstName,
        role: result.jobTitle,
        company: result.companyName,
      }).slice(0, 500)
    : typed || null;
  if (template) {
    await db().update(jobInvites).set({ note }).where(eq(jobInvites.id, result.inviteId));
  }
  await mail().send({
    to: result.email,
    ...inviteToApplyEmail({
      url: `${siteUrl()}/jobs/${jobId}`,
      firstName: result.firstName,
      companyName: result.companyName,
      jobTitle: result.jobTitle,
      note,
      profileUrl: `${siteUrl()}/profile`,
      replyUrl: `${siteUrl()}/invitations/${result.inviteId}`,
      fit: result.fit,
    }),
  });
  await tell({
    userId: text(formData, "userId"),
    type: "invite",
    title: `${result.companyName} invited you to apply`,
    body: result.fit ? `${result.jobTitle}. ${result.fit}` : result.jobTitle,
    url: `/invitations/${result.inviteId}`,
    dedupeKey: `invite:${jobId}`,
  });
  after(() => track("candidate_invited", { userId, companyId, jobId }));
  redirect(back("done=invited"));
}

export async function createPromotionAction(formData: FormData) {
  const companyId = await memberOf(formData);
  const userId = await requireUserId("/employers/promote");
  const result = await createPromotion(
    db(),
    companyId,
    userId,
    {
      jobId: text(formData, "jobId"),
      headline: text(formData, "headline"),
      pitch: text(formData, "pitch"),
      days: text(formData, "days"),
    },
    new Date(),
    billingOn() ? "unpaid" : "pending",
  );
  if (!result.ok) {
    redirect(
      `/employers/promote?company=${companyId}&error=${encodeURIComponent(result.message)}&field=${result.field}`,
    );
  }
  if (billingOn()) await payFor(companyId, result.id);
  redirect(`/employers/promote?company=${companyId}&done=submitted`);
}

/** Off to checkout for a promotion that's waiting for payment. */
async function payFor(companyId: string, promotionId: string) {
  const promo = (await companyPromotions(db(), companyId)).find(
    (p) => p.id === promotionId && p.state === "awaiting_payment",
  );
  if (!promo) redirect(`/employers/promote?company=${companyId}`);
  const days = Math.round((promo.endsAt.getTime() - promo.startsAt.getTime()) / 86_400_000);
  const me = await currentUser();
  redirect(
    await promotionCheckoutUrl(
      companyId,
      { id: promo.id, days, headline: promo.headline },
      me?.email ?? null,
    ),
  );
}

export async function payPromotionAction(formData: FormData) {
  const companyId = await memberOf(formData);
  await payFor(companyId, text(formData, "id"));
}

export async function cancelPromotionAction(formData: FormData) {
  const companyId = await memberOf(formData);
  await cancelUnpaidPromotion(db(), companyId, text(formData, "id"));
  redirect(`/employers/promote?company=${companyId}&done=removed`);
}

export async function togglePromotionAction(formData: FormData) {
  const companyId = await memberOf(formData);
  const pause = text(formData, "pause") === "1";
  await setPromotionPaused(db(), companyId, text(formData, "id"), pause);
  redirect(`/employers/promote?company=${companyId}&done=${pause ? "paused" : "resumed"}`);
}

// --- Pipeline ---------------------------------------------------------------------------------

export async function shortlistAction(formData: FormData) {
  const { companyId, jobId, userId } = await onJob(formData, "manage");
  await withCandidates(companyId, "/employers/candidates");
  const candidateId = text(formData, "userId");
  const result = await shortlistCandidate(db(), {
    companyId,
    jobId,
    userId: candidateId,
    addedBy: userId,
  });
  if (!result.ok) redirect(backTo(formData, jobId, companyId, `error=${enc(result.message)}`));
  // Tell the role's hiring managers there's someone to look at (once a day per role).
  const team = await jobTeam(db(), companyId, jobId);
  const day = new Date().toISOString().slice(0, 10);
  for (const t of team) {
    if (t.role !== "hiring_manager") continue;
    await tell({
      userId: t.userId,
      type: "team",
      title: "New candidates to review",
      body: "Your team shortlisted someone. Leave a thumbs up or down.",
      url: pipelinePath(jobId, companyId),
      dedupeKey: `review:${jobId}:${day}`,
    });
  }
  await track("candidate_shortlisted", { userId, companyId, jobId });
  redirect(backTo(formData, jobId, companyId, "done=shortlisted"));
}

export async function moveCandidateAction(formData: FormData) {
  const { companyId, jobId, userId } = await onJob(formData, "manage");
  const stage = text(formData, "stage");
  const moved = await moveCandidate(db(), {
    companyId,
    jobId,
    userId: text(formData, "userId"),
    stage,
    actorId: userId,
    reason: text(formData, "reason") || null,
  });
  if (!moved || !isStage(stage))
    redirect(
      backTo(formData, jobId, companyId, `error=${enc("That move didn’t work. Try again.")}`),
    );
  await track("candidate_moved", { userId, companyId, jobId, stage });
  // People who applied here see each move: their own list updates and they get a short notice.
  const update = await applicantUpdate(db(), {
    companyId,
    jobId,
    userId: text(formData, "userId"),
  });
  if (update)
    await tell({
      userId: update.userId,
      type: "application",
      title: `${update.jobTitle}: ${update.label}`,
      body: update.line,
      url: "/saved?tab=applications",
      dedupeKey: `application:${jobId}:${update.stage}`,
    });
  if (stage === "hired") await syncNeedFromRole(db(), jobId, userId);
  redirect(backTo(formData, jobId, companyId, `done=moved&to=${enc(STAGE_LABEL[stage])}`));
}

export async function removeFromPipelineAction(formData: FormData) {
  const { companyId, jobId } = await onJob(formData, "manage");
  await removeFromPipeline(db(), companyId, jobId, text(formData, "userId"));
  redirect(pipelinePath(jobId, companyId, "done=removed"));
}

/** Tell whoever shortlisted the candidate that a teammate weighed in. */
async function tellAboutFeedback(
  ctx: { companyId: string; jobId: string; userId: string },
  candidateId: string,
  addedBy: string | null,
  what: string,
) {
  if (!addedBy || addedBy === ctx.userId) return;
  await tell({
    userId: addedBy,
    type: "team",
    title: `${await displayName(ctx.userId)} ${what}`,
    body: "On a candidate you shortlisted.",
    url: candidatePath(ctx.jobId, ctx.companyId, candidateId, "", "#feedback"),
    dedupeKey: `feedback:${ctx.jobId}:${candidateId}:${ctx.userId}:${new Date().toISOString().slice(0, 10)}`,
  });
}

export async function addNoteAction(formData: FormData) {
  const ctx = await onJob(formData, "review");
  const candidateId = text(formData, "userId");
  const result = await addCandidateNote(db(), {
    companyId: ctx.companyId,
    jobId: ctx.jobId,
    userId: candidateId,
    authorId: ctx.userId,
    body: text(formData, "body"),
  });
  const back = (q: string) => candidatePath(ctx.jobId, ctx.companyId, candidateId, q, "#feedback");
  if (!result.ok) redirect(back(`error=${enc(result.message)}`));
  await tellAboutFeedback(ctx, candidateId, result.addedBy, "left a note");
  redirect(back("done=noted"));
}

export async function voteAction(formData: FormData) {
  const ctx = await onJob(formData, "review");
  const candidateId = text(formData, "userId");
  const result = await setCandidateVote(db(), {
    companyId: ctx.companyId,
    jobId: ctx.jobId,
    userId: candidateId,
    authorId: ctx.userId,
    vote: text(formData, "vote"),
  });
  if (result.ok && result.vote)
    await tellAboutFeedback(
      ctx,
      candidateId,
      result.addedBy,
      result.vote === "up" ? "gave a thumbs up" : "gave a thumbs down",
    );
  redirect(
    backTo(
      formData,
      ctx.jobId,
      ctx.companyId,
      result.ok ? "done=voted" : `error=${enc("Shortlist this candidate before voting.")}`,
      "#feedback",
    ),
  );
}

// --- Conversations ----------------------------------------------------------------------------

export async function sendMessageAction(formData: FormData) {
  const { companyId, jobId, userId } = await onJob(formData, "manage");
  const candidateId = text(formData, "userId");
  const back = (q: string) => candidatePath(jobId, companyId, candidateId, q, "#conversation");
  if (!(await allow("messagePerUser", userId)))
    redirect(back(`error=${enc("That’s a lot of messages. Try again in a little while.")}`));
  const result = await sendEmployerMessage(db(), {
    companyId,
    jobId,
    candidateId,
    senderId: userId,
    body: text(formData, "body"),
  });
  if (!result.ok) redirect(back(`error=${enc(result.message)}`));
  await tell({
    userId: candidateId,
    type: "message",
    title: `${result.senderName} sent you a message`,
    body: result.jobTitle,
    url: `/invitations/${result.inviteId}`,
  });
  if (result.email) {
    await mail().send({
      to: result.candidateEmail,
      ...newMessageEmail({
        url: `${siteUrl()}/invitations/${result.inviteId}`,
        senderName: result.senderName,
        jobTitle: result.jobTitle,
        body: result.body,
        toCandidate: true,
        settingsUrl: `${siteUrl()}/notifications#settings`,
      }),
    });
  }
  await track("message_sent", { userId, companyId, jobId, from: "employer" });
  redirect(back("done=sent"));
}

// --- Team -------------------------------------------------------------------------------------

export async function inviteTeammateAction(formData: FormData) {
  const companyId = await memberOf(formData);
  const userId = await requireUserId("/employers/team");
  const email = text(formData, "email");
  const role = text(formData, "role");
  const jobIds = formData.getAll("jobIds").map(String);
  const keep = `email=${enc(email)}&role=${enc(role)}${jobIds.map((j) => `&job=${enc(j)}`).join("")}`;
  const fail = (message: string, field: string) =>
    `/employers/team?company=${companyId}&error=${enc(message)}&field=${field}&${keep}#invite`;
  if (!(await allow("teamInvitePerCompany", companyId)))
    redirect(fail("That’s the daily limit for team invitations. Try again tomorrow.", "email"));
  const result = await inviteTeammate(db(), { companyId, invitedBy: userId, email, role, jobIds });
  if (!result.ok) redirect(fail(result.message, result.field));
  const inviterName = await displayName(userId);
  if (result.outcome === "invited" && result.token) {
    await mail().send({
      to: result.email,
      ...teamInviteEmail({
        url: `${siteUrl()}/employers/join/${result.token}`,
        companyName: result.companyName,
        inviterName,
        role: result.role,
        jobTitles: result.jobTitles,
        days: TEAM_INVITE_DAYS,
      }),
    });
  } else if (result.userId) {
    await tell({
      userId: result.userId,
      type: "team",
      title:
        result.role === "hiring_manager"
          ? `${inviterName} added you to ${result.jobTitles.join(", ")}`
          : `You’re now ${result.role === "recruiter" ? "a recruiter" : result.role === "finance" ? "on finance" : "a workforce planner"} at ${result.companyName}`,
      body: "Open your hiring dashboard to take a look.",
      url: `/employers/dashboard?company=${companyId}`,
    });
  }
  await track("teammate_invited", { userId, companyId, role: result.role });
  redirect(`/employers/team?company=${companyId}&done=${result.outcome}&who=${enc(result.email)}`);
}

export async function revokeTeamInviteAction(formData: FormData) {
  const companyId = await memberOf(formData);
  await revokeTeamInvite(db(), companyId, text(formData, "id"));
  redirect(`/employers/team?company=${companyId}&done=revoked`);
}

export async function removeTeammateAction(formData: FormData) {
  const companyId = await memberOf(formData);
  const actorId = await requireUserId("/employers/team");
  const result = await removeTeammate(db(), {
    companyId,
    actorId,
    userId: text(formData, "userId"),
  });
  redirect(
    `/employers/team?company=${companyId}&${result.ok ? "done=removed" : `error=${enc(result.message)}`}`,
  );
}

export async function removeCollaboratorAction(formData: FormData) {
  const companyId = await memberOf(formData);
  await removeCollaborator(db(), companyId, text(formData, "jobId"), text(formData, "userId"));
  redirect(`/employers/team?company=${companyId}&done=unassigned`);
}

// --- Candidate search -------------------------------------------------------------------------

export async function saveTalentSearchAction(formData: FormData) {
  const companyId = await memberOf(formData);
  await withCandidates(companyId, "/employers/candidates");
  const userId = await requireUserId("/employers/candidates");
  const query = text(formData, "query");
  const result = await saveTalentSearch(db(), {
    companyId,
    userId,
    name: text(formData, "name"),
    filters: parseTalentFilters(new URLSearchParams(query)),
  });
  redirect(
    `/employers/candidates?company=${companyId}&${query}&${result.ok ? `saved=${result.id}` : `error=${enc(result.message)}`}`,
  );
}

export async function deleteTalentSearchAction(formData: FormData) {
  const companyId = await memberOf(formData);
  const userId = await requireUserId("/employers/candidates");
  await deleteTalentSearch(db(), userId, text(formData, "id"));
  redirect(`/employers/candidates?company=${companyId}&done=deleted`);
}

// --- Outreach ---------------------------------------------------------------------------------

export async function saveTemplateAction(formData: FormData) {
  const companyId = await memberOf(formData);
  const userId = await requireUserId("/employers/outreach");
  const result = await saveTemplate(db(), {
    companyId,
    createdBy: userId,
    title: text(formData, "title"),
    body: text(formData, "body"),
  });
  if (!result.ok)
    redirect(
      `/employers/outreach?company=${companyId}&error=${enc(result.message)}&field=${result.field}&title=${enc(text(formData, "title"))}#templates`,
    );
  redirect(`/employers/outreach?company=${companyId}&done=template#templates`);
}

export async function deleteTemplateAction(formData: FormData) {
  const companyId = await memberOf(formData);
  await deleteTemplate(db(), companyId, text(formData, "id"));
  redirect(`/employers/outreach?company=${companyId}&done=deleted#templates`);
}

// --- Outcomes and the company page ------------------------------------------------------------

export async function recordOutcomeAction(formData: FormData) {
  const { companyId, jobId, userId } = await onJob(formData, "manage");
  const hiredUserId = text(formData, "hiredUserId");
  const result = await recordOutcome(db(), {
    companyId,
    jobId,
    outcome: text(formData, "outcome"),
    recordedBy: userId,
    ...(hiredUserId ? { hiredUserId } : {}),
  });
  const back = (q: string) => `/employers/jobs/${enc(jobId)}?company=${companyId}&${q}#outcome`;
  if (!result.ok) redirect(back(`error=${enc(result.message)}`));
  await syncNeedFromRole(db(), jobId, userId);
  redirect(back(`done=${result.closed ? "outcome-closed" : "outcome"}`));
}

export async function clearOutcomeAction(formData: FormData) {
  const { companyId, jobId } = await onJob(formData, "manage");
  await clearOutcome(db(), companyId, jobId);
  redirect(`/employers/jobs/${enc(jobId)}?company=${companyId}&done=outcome-cleared#outcome`);
}

export async function saveAboutAction(formData: FormData) {
  const companyId = await memberOf(formData);
  const result = await setCompanyAbout(db(), companyId, text(formData, "about"));
  redirect(
    `/employers/company?company=${companyId}&${result.ok ? "done=saved" : `error=${enc(result.message)}`}`,
  );
}

/** Set the skills a role is measured on, from the board. */
export async function setMustHavesAction(formData: FormData) {
  const { companyId, jobId } = await onJob(formData, "manage");
  const picked = [text(formData, "mustHaveSkills"), ...formData.getAll("add").map(String)]
    .filter(Boolean)
    .join(", ");
  const result = await setMustHaves(db(), companyId, jobId, picked);
  redirect(
    pipelinePath(
      jobId,
      companyId,
      result.ok ? "done=skills" : `error=${enc(result.message)}&editSkills=1`,
    ),
  );
}

/** Turn the skills-first board on or off for a role. */
export async function setSkillsFirstAction(formData: FormData) {
  const { companyId, jobId } = await onJob(formData, "manage");
  const on = text(formData, "on") === "1";
  await setSkillsFirst(db(), companyId, jobId, on);
  redirect(pipelinePath(jobId, companyId, on ? "done=skillsfirst" : "done=namesfirst"));
}
