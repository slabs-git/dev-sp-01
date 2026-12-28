"use server";

import { hideCompany, hideCompanyByDomain, showCompany } from "@samepath/members";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { safeRedirect } from "@/lib/safe-redirect";
import { requireUserId } from "@/lib/session";

/** Add a query flag to a local path, keeping any #fragment at the end. */
const withFlag = (back: string, flag: string) => {
  const [path, hash] = back.split("#", 2);
  return `${path}${path!.includes("?") ? "&" : "?"}${flag}${hash ? `#${hash}` : ""}`;
};

/** Leave a company out of the person's job searches, then go back where they were. */
export async function hideCompanyAction(formData: FormData) {
  const back = safeRedirect(formData.get("back"), "/jobs");
  const userId = await requireUserId(back);
  // Company pages send the id; job cards, which only know the domain, send that.
  const domain = formData.get("companyDomain");
  const ok =
    typeof domain === "string" && domain
      ? await hideCompanyByDomain(db(), userId, domain)
      : await hideCompany(db(), userId, String(formData.get("companyId") ?? ""));
  redirect(withFlag(back, ok ? "hidden=1" : "hidden=limit"));
}

/** Put a hidden company back into the person's searches. */
export async function showCompanyAction(formData: FormData) {
  const back = safeRedirect(formData.get("back"), "/jobs");
  const userId = await requireUserId(back);
  await showCompany(db(), userId, String(formData.get("companyId") ?? ""));
  redirect(withFlag(back, "hidden=0"));
}
