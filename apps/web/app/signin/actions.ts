"use server";

import { AuthError } from "next-auth";
import { redirect } from "next/navigation";
import { z } from "zod";
import { checkPasswordLogin, signUpWithPassword } from "@samepath/members";
import { track } from "@samepath/ops";
import { signIn, socialProviders } from "@/auth";
import { db } from "@/lib/db";
import { allow, requestIp } from "@/lib/limits";
import { sendConfirmation, startSession } from "@/lib/password-session";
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

export async function socialSignIn(formData: FormData) {
  const provider = String(formData.get("provider") ?? "");
  if (!socialProviders.some((p) => p.id === provider)) redirect("/signin");
  await signIn(provider, { redirectTo: safeRedirect(formData.get("next")) });
}

/** Username (or email) and password. Limits slow guessing per login and per machine. */
export async function passwordSignIn(formData: FormData) {
  const next = safeRedirect(formData.get("next"));
  const login = String(formData.get("login") ?? "")
    .trim()
    .toLowerCase()
    .slice(0, 254);
  const password = String(formData.get("password") ?? "");
  const back = (error: string) =>
    redirect(
      `/signin/password?error=${error}&next=${encodeURIComponent(next)}&login=${encodeURIComponent(login)}`,
    );
  if (!login || !password) back("missing");
  const ok =
    (await allow("passwordPerIp", await requestIp())) && (await allow("passwordPerLogin", login));
  if (!ok) back("throttled");
  const userId = await checkPasswordLogin(db(), login, password);
  if (!userId) back("wrong");
  await startSession(userId!);
  redirect(next);
}

/** A new account with a username, email and password; we send a link to confirm the address. */
export async function passwordSignUp(formData: FormData) {
  const next = safeRedirect(formData.get("next"));
  const username = String(formData.get("username") ?? "").slice(0, 60);
  const email = String(formData.get("email") ?? "").slice(0, 254);
  const back = (error: string) =>
    redirect(
      `/signup?error=${error}&next=${encodeURIComponent(next)}&username=${encodeURIComponent(username.trim())}&email=${encodeURIComponent(email.trim())}`,
    );
  if (!(await allow("signUpPerIp", await requestIp()))) back("throttled");
  const made = await signUpWithPassword(db(), {
    username,
    email,
    password: String(formData.get("password") ?? ""),
  });
  if (!made.ok) back(made.error);
  const userId = (made as { userId: string }).userId;
  await track("signed_up", { userId, method: "password" });
  await sendConfirmation(userId);
  await startSession(userId);
  redirect(next === "/account" ? "/account?welcome=1" : next);
}
