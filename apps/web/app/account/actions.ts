"use server";

import { redirect } from "next/navigation";
import { auth, signOut } from "@/auth";
import { deleteUser } from "@/lib/account";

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
