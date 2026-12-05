import "server-only";
import { isAdmin } from "@samepath/admin";
import { notFound } from "next/navigation";
import { db } from "./db";
import { currentUserId } from "./session";

/** The admin's user id. Anyone else gets a 404, so the console's existence isn't advertised. */
export async function requireAdmin(): Promise<string> {
  const userId = await currentUserId();
  if (!userId || !(await isAdmin(db(), userId))) notFound();
  return userId;
}
