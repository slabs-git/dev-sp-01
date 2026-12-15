import { DrizzleAdapter } from "@auth/drizzle-adapter";
import { accounts, sessions, users, verificationTokens } from "@samepath/db";
import { confirmEmailForPassword } from "@samepath/members";
import { and, desc, eq, isNull, lt } from "drizzle-orm";
import { createMailer, magicLinkEmail } from "@samepath/email";
import NextAuth from "next-auth";
import type { Provider } from "next-auth/providers";
import Google from "next-auth/providers/google";
import LinkedIn from "next-auth/providers/linkedin";
import Twitter from "next-auth/providers/twitter";
import Resend from "next-auth/providers/resend";
import { track } from "@samepath/ops";
import { db } from "@/lib/db";
import { allow, requestIp } from "@/lib/limits";

const mailer = createMailer();

const providers: Provider[] = [
  // Magic link. Delivery goes through our mailer: Resend in production, the outbox folder without a key.
  Resend({
    from: process.env.EMAIL_FROM ?? "samepath <hello@samepath.io>",
    maxAge: 24 * 60 * 60,
    async sendVerificationRequest({ identifier, url }) {
      await mailer.send({ to: identifier, ...magicLinkEmail(url) });
    },
  }),
];
// Each social sign-in turns on when its credentials are configured. All three only hand over an
// address their owner has confirmed, so signing in with one joins an account that already uses
// that address (the person proved they own it), rather than refusing.
const social: { id: string; label: string }[] = [];
if (process.env.AUTH_GOOGLE_ID && process.env.AUTH_GOOGLE_SECRET) {
  providers.push(Google({ allowDangerousEmailAccountLinking: true }));
  social.push({ id: "google", label: "Google" });
}
if (process.env.AUTH_LINKEDIN_ID && process.env.AUTH_LINKEDIN_SECRET) {
  // Sign In with LinkedIn using OpenID Connect (scopes openid, profile, email).
  providers.push(LinkedIn({ allowDangerousEmailAccountLinking: true }));
  social.push({ id: "linkedin", label: "LinkedIn" });
}
if (process.env.AUTH_TWITTER_ID && process.env.AUTH_TWITTER_SECRET) {
  // X (OAuth 2.0). The users.email scope and confirmed_email field return the account's
  // confirmed address; the app needs "Request email from users" turned on in the X portal.
  const base = Twitter({ allowDangerousEmailAccountLinking: true });
  providers.push({
    ...base,
    name: "X",
    authorization: "https://x.com/i/oauth2/authorize?scope=users.read tweet.read users.email",
    userinfo: "https://api.x.com/2/users/me?user.fields=profile_image_url,confirmed_email",
    profile({ data }: { data: XUser }) {
      return {
        id: data.id,
        name: data.name,
        email: data.confirmed_email ?? null,
        image: data.profile_image_url,
      };
    },
  } as Provider);
  social.push({ id: "twitter", label: "X" });
}

type XUser = { id: string; name: string; profile_image_url?: string; confirmed_email?: string };

/** The social sign-ins configured on this deploy, in the order the sign-in page shows them. */
export const socialProviders = social;
export const googleEnabled = social.some((p) => p.id === "google");

// Lazy config: the database connection opens on the first request, not when the build imports this file.
export const { handlers, auth, signIn, signOut } = NextAuth(() => ({
  adapter: DrizzleAdapter(db(), {
    usersTable: users,
    accountsTable: accounts,
    sessionsTable: sessions,
    verificationTokensTable: verificationTokens,
  }),
  session: { strategy: "database", maxAge: 30 * 24 * 60 * 60 },
  providers,
  pages: { signIn: "/signin", verifyRequest: "/signin/check-email", error: "/signin" },
  trustHost: true,
  events: {
    async createUser({ user }) {
      await track("signed_up", { userId: user.id ?? null });
    },
    async signIn({ user, account }) {
      if (!user.id || !account) return;
      const d = db();
      // Google, LinkedIn and X only share confirmed addresses, so count it as verified, as an
      // email link does.
      if (account.type === "oauth" || account.type === "oidc")
        await d
          .update(users)
          .set({ emailVerified: new Date() })
          .where(and(eq(users.id, user.id), isNull(users.emailVerified)));
      // The address's owner is here. A password someone set before the address was confirmed
      // goes, along with any sessions it opened (this sign-in's session is the newest).
      if (await confirmEmailForPassword(d, user.id)) {
        const [latest] = await d
          .select({ expires: sessions.expires })
          .from(sessions)
          .where(eq(sessions.userId, user.id))
          .orderBy(desc(sessions.expires))
          .limit(1);
        if (latest)
          await d
            .delete(sessions)
            .where(and(eq(sessions.userId, user.id), lt(sessions.expires, latest.expires)));
      }
    },
  },
  callbacks: {
    // Throttle magic links by address and by machine, so nobody can flood an inbox or our sending
    // quota. Here rather than in the form action, so direct POSTs to /api/auth/signin/resend are
    // limited too. Returning a path redirects there instead of sending.
    async signIn({ user, email, account, profile }) {
      if (account?.type === "oauth" || account?.type === "oidc") {
        // Every account needs an address: alerts and sign-in links go there.
        if (!user.email) return "/signin?error=NoEmail";
        if (profile?.email_verified === false) return "/signin?error=NoEmail";
        return true;
      }
      if (!email?.verificationRequest) return true;
      const address = (user.email ?? "").toLowerCase();
      const ok =
        (await allow("signInPerEmail", address)) && (await allow("signInPerIp", await requestIp()));
      return ok || "/signin?error=throttled";
    },
    session({ session, user }) {
      session.user.id = user.id;
      return session;
    },
  },
}));
