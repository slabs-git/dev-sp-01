"use server";

import { claimCompany } from "@samepath/employers";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { currentUser } from "@/lib/session";

export async function claimAction(formData: FormData) {
  const user = await currentUser();
  if (!user) redirect("/signin?next=/employers/claim");
  const name = String(formData.get("companyName") ?? "");
  const result = await claimCompany(db(), user, name || undefined);
  if (!result.ok) redirect(`/employers/claim?error=${result.reason}`);
  redirect(`/employers/dashboard?company=${result.companyId}&claimed=1`);
}
