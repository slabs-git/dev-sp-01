"use server";

import { AuthError } from "next-auth";
import { redirect } from "next/navigation";
import { z } from "zod";
import { signIn } from "@/auth";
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
  // Rate limits are checked in the signIn callback (auth.ts), which also covers the Auth.js endpoint.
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
