"use server";

import { AuthError } from "next-auth";
import { redirect } from "next/navigation";
import { z } from "zod";
import { signIn } from "@/auth";
import { allow, requestIp } from "@/lib/limits";
import { safeRedirect } from "@/lib/safe-redirect";

const Email = z.email().max(254);

export async function emailSignIn(formData: FormData) {
  const next = safeRedirect(formData.get("next"));
  const email = Email.safeParse(
    String(formData.get("email") ?? "")
      .trim()
      .toLowerCase(),
  );
  if (!email.success) redirect(`/signin?error=email&next=${encodeURIComponent(next)}`);
  // Throttle by address and by machine, so nobody can flood an inbox or our sending quota.
  if (
    !(await allow("signInPerEmail", email.data)) ||
    !(await allow("signInPerIp", await requestIp()))
  ) {
    redirect(`/signin?error=throttled&next=${encodeURIComponent(next)}`);
  }
  try {
    await signIn("resend", { email: email.data, redirectTo: next });
  } catch (err) {
    // signIn redirects by throwing; only real auth failures are handled here.
    if (err instanceof AuthError) redirect(`/signin?error=send&next=${encodeURIComponent(next)}`);
    throw err;
  }
}

export async function googleSignIn(formData: FormData) {
  await signIn("google", { redirectTo: safeRedirect(formData.get("next")) });
}
