import { DrizzleAdapter } from "@auth/drizzle-adapter";
import { accounts, sessions, users, verificationTokens } from "@samepath/db";
import { createMailer, magicLinkEmail } from "@samepath/email";
import NextAuth from "next-auth";
import type { Provider } from "next-auth/providers";
import Google from "next-auth/providers/google";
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
// Google sign-in turns on when its credentials are configured.
if (process.env.AUTH_GOOGLE_ID && process.env.AUTH_GOOGLE_SECRET) providers.push(Google);

export const googleEnabled = providers.length > 1;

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
  },
  callbacks: {
    // Throttle magic links by address and by machine, so nobody can flood an inbox or our sending
    // quota. Here rather than in the form action, so direct POSTs to /api/auth/signin/resend are
    // limited too. Returning a path redirects there instead of sending.
    async signIn({ user, email }) {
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
