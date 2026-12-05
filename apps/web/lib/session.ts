import "server-only";
import { users } from "@samepath/db";
import { eq } from "drizzle-orm";
import { redirect } from "next/navigation";
import { db } from "./db";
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

/** The signed-in user's row (email and whether it's verified), for checks beyond "signed in". */
export async function currentUser() {
  const id = await currentUserId();
  if (!id) return undefined;
  const [row] = await db()
    .select({
      id: users.id,
      email: users.email,
      emailVerified: users.emailVerified,
      role: users.role,
    })
    .from(users)
    .where(eq(users.id, id));
  return row;
}
