"use server";

import { createApiKey, revokeApiKey } from "@samepath/mcp";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { auth, signOut } from "@/auth";
import { deleteUser } from "@/lib/account";
import { syncKeyPlans } from "@samepath/billing";
import { billingOn } from "@/lib/billing";
import { db } from "@/lib/db";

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
