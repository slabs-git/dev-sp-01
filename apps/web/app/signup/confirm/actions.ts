"use server";

import { confirmPasswordEmail } from "@samepath/members";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";

export async function confirmEmailAction(formData: FormData) {
  const secret = process.env.AUTH_SECRET;
  const q = {
    u: String(formData.get("u") ?? ""),
    e: String(formData.get("e") ?? ""),
    s: String(formData.get("s") ?? ""),
  };
  const result = secret ? await confirmPasswordEmail(db(), q, secret) : "invalid";
  redirect(result === "confirmed" ? "/signup/confirm?done=1" : `/signup/confirm?error=${result}`);
}
