"use server";

import { acceptTeamInvite } from "@samepath/employers";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { currentUser } from "@/lib/session";

const REASON: Record<string, string> = {
  not_found: "That invitation isn’t valid any more.",
  expired: "That invitation has expired. Ask for a new one.",
  wrong_email: "Sign in with the address the invitation was sent to.",
  unverified: "Confirm your email address first by signing in with a link.",
};

export async function acceptTeamInviteAction(formData: FormData) {
  const token = String(formData.get("token") ?? "");
  const path = `/employers/join/${encodeURIComponent(token)}`;
  const user = await currentUser();
  if (!user) redirect(`/signin?next=${encodeURIComponent(path)}`);
  const result = await acceptTeamInvite(db(), token, user);
  if (!result.ok)
    redirect(`${path}?error=${encodeURIComponent(REASON[result.reason] ?? "Try again.")}`);
  redirect(
    result.jobId
      ? `/employers/jobs/${result.jobId}/pipeline?company=${result.companyId}&joined=1`
      : `/employers/dashboard?company=${result.companyId}&claimed=1`,
  );
}
