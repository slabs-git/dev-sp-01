"use server";

import { createApiKey, revokeApiKey } from "@samepath/mcp";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { removePassword, setPassword } from "@samepath/members";
import { auth, signIn, signOut, socialProviders } from "@/auth";
import { deleteUser } from "@/lib/account";
import { syncKeyPlans } from "@samepath/billing";
import { billingOn } from "@/lib/billing";
import { db } from "@/lib/db";
import { allow } from "@/lib/limits";
import { sendConfirmation } from "@/lib/password-session";

export async function signOutAction() {
  await signOut({ redirectTo: "/" });
}

export async function deleteAccountAction(formData: FormData) {
  const session = await auth();
  const userId = session?.user?.id;
  if (!userId) redirect("/signin?next=/account");
  if (formData.get("confirm") !== "delete") redirect("/account?error=confirm");
  await deleteUser(userId);
  // The session row is gone with the user; clear the cookie too.
  await signOut({ redirectTo: "/?deleted=1" });
}

export type CreateKeyState = { token?: string; error?: string } | null;

/** Make an MCP API key. The secret goes back to the form once and is never stored. */
export async function createApiKeyAction(
  _prev: CreateKeyState,
  formData: FormData,
): Promise<CreateKeyState> {
  const userId = (await auth())?.user?.id;
  if (!userId) redirect("/signin?next=/account");
  const name = formData.get("name");
  const made = await createApiKey(db(), userId, typeof name === "string" ? name : "");
  if (!made.ok) return { error: "You have the most keys allowed. Revoke one you don’t use first." };
  // A new key starts on the plan its owner has already paid for.
  if (billingOn()) await syncKeyPlans(db(), userId);
  revalidatePath("/account");
  return { token: made.token };
}

export async function revokeApiKeyAction(formData: FormData) {
  const userId = (await auth())?.user?.id;
  if (!userId) redirect("/signin?next=/account");
  const id = formData.get("id");
  if (typeof id === "string") await revokeApiKey(db(), userId, id);
  revalidatePath("/account");
}

export async function setPasswordAction(formData: FormData) {
  const userId = (await auth())?.user?.id;
  if (!userId) redirect("/signin?next=/account");
  const result = await setPassword(db(), userId, {
    username: String(formData.get("username") ?? ""),
    password: String(formData.get("password") ?? ""),
  });
  redirect(
    result.ok ? "/account?pw=saved#signing-in" : `/account?pwerror=${result.error}#signing-in`,
  );
}

export async function removePasswordAction() {
  const userId = (await auth())?.user?.id;
  if (!userId) redirect("/signin?next=/account");
  await removePassword(db(), userId);
  redirect("/account?pw=removed#signing-in");
}

export async function resendConfirmationAction() {
  const userId = (await auth())?.user?.id;
  if (!userId) redirect("/signin?next=/account");
  if (!(await allow("verifyPerUser", userId))) redirect("/account?pwerror=throttled#signing-in");
  await sendConfirmation(userId);
  redirect("/account?pw=sent#signing-in");
}

export async function connectAction(formData: FormData) {
  const provider = String(formData.get("provider") ?? "");
  if (!socialProviders.some((p) => p.id === provider)) redirect("/account");
  // Signed in already, so Auth.js adds this sign-in to the current account.
  await signIn(provider, { redirectTo: "/account#signing-in" });
}
