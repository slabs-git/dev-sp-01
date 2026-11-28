import "server-only";
import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { safeRedirect } from "./safe-redirect";

/** The signed-in user's id, or undefined. */
export async function currentUserId(): Promise<string | undefined> {
  return (await auth())?.user?.id ?? undefined;
}

/** The signed-in user's id; otherwise off to sign in, coming back to `next` afterwards. */
export async function requireUserId(next: string): Promise<string> {
  const id = await currentUserId();
  if (!id) redirect(`/signin?next=${encodeURIComponent(safeRedirect(next, "/"))}`);
  return id;
}
