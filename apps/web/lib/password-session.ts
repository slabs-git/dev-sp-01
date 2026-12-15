import "server-only";
import { passwordLogins, sessions, users } from "@samepath/db";
import { confirmEmailEmail } from "@samepath/email";
import { confirmEmailUrl } from "@samepath/members";
import { eq } from "drizzle-orm";
import { cookies, headers } from "next/headers";
import { randomBytes } from "node:crypto";
import { db } from "./db";
import { mail } from "./mail";
import { siteUrl } from "./urls";

const MAX_AGE = 30 * 24 * 60 * 60;

/**
 * Open a database session for someone who signed in with a password, the same kind of session
 * Auth.js makes for email links and Google, LinkedIn and X: a row in sessions and its cookie.
 * Auth.js's own password provider only works with JWT sessions, which we don't use, because
 * database sessions can be revoked (sign out everywhere, account deletion).
 */
export async function startSession(userId: string): Promise<void> {
  const sessionToken = randomBytes(32).toString("hex");
  const expires = new Date(Date.now() + MAX_AGE * 1000);
  await db().insert(sessions).values({ sessionToken, userId, expires });
  const secure = await usesSecureCookies();
  (await cookies()).set(`${secure ? "__Secure-" : ""}authjs.session-token`, sessionToken, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    secure,
    expires,
  });
}

/** Mirrors how Auth.js chooses its cookie names: from AUTH_URL, else the request's protocol. */
async function usesSecureCookies(): Promise<boolean> {
  const envUrl = process.env.AUTH_URL ?? process.env.NEXTAUTH_URL;
  if (envUrl) return envUrl.startsWith("https:");
  const proto = (await headers()).get("x-forwarded-proto") ?? "https";
  return proto.startsWith("https");
}

/** Email the address-confirmation link for a password account. */
export async function sendConfirmation(userId: string): Promise<void> {
  const secret = process.env.AUTH_SECRET;
  if (!secret) throw new Error("AUTH_SECRET must be set");
  const [user] = await db()
    .select({ id: users.id, email: users.email, username: passwordLogins.username })
    .from(users)
    .innerJoin(passwordLogins, eq(passwordLogins.userId, users.id))
    .where(eq(users.id, userId));
  if (!user) return;
  await mail().send({
    to: user.email,
    ...confirmEmailEmail({
      url: confirmEmailUrl(siteUrl(), user, secret),
      username: user.username,
    }),
  });
}
