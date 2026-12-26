import "server-only";
import {
  accounts,
  passwordLogins,
  blockSkills,
  events,
  hiddenCompanies,
  profileBlocks,
  profiles,
  savedJobs,
  applications,
  resumeSettings,
  tailoredResumes,
  savedSearches,
  sessions,
  users,
  verificationTokens,
} from "@samepath/db";
import { eq, inArray } from "drizzle-orm";
import { db } from "./db";

/** Everything samepath holds about one user, for the "download my data" export (privacy bar). */
export async function exportUserData(userId: string) {
  const d = db();
  const [user] = await d.select().from(users).where(eq(users.id, userId));
  if (!user) return null;
  const [profile] = await d.select().from(profiles).where(eq(profiles.userId, userId));
  const blocks = profile
    ? await d.select().from(profileBlocks).where(eq(profileBlocks.profileId, userId))
    : [];
  const skills = blocks.length
    ? await d
        .select()
        .from(blockSkills)
        .where(
          inArray(
            blockSkills.blockId,
            blocks.map((b) => b.id),
          ),
        )
    : [];
  return {
    exportedAt: new Date().toISOString(),
    user: {
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
      createdAt: user.createdAt,
      emailVerified: user.emailVerified,
    },
    // Email links leave no accounts row; linked providers such as Google do. The password hash
    // itself is never exported.
    signInMethods: [
      ...(user.emailVerified ? ["email"] : []),
      ...((
        await d
          .select({ userId: passwordLogins.userId })
          .from(passwordLogins)
          .where(eq(passwordLogins.userId, userId))
      ).length
        ? ["password"]
        : []),
      ...(
        await d
          .select({ provider: accounts.provider })
          .from(accounts)
          .where(eq(accounts.userId, userId))
      ).map((a) => a.provider),
    ],
    profile: profile ?? null,
    profileBlocks: blocks.map((b) => ({ ...b, skills: skills.filter((s) => s.blockId === b.id) })),
    savedJobs: await d.select().from(savedJobs).where(eq(savedJobs.userId, userId)),
    savedSearches: await d.select().from(savedSearches).where(eq(savedSearches.userId, userId)),
    applications: await d.select().from(applications).where(eq(applications.userId, userId)),
    hiddenCompanies: await d
      .select()
      .from(hiddenCompanies)
      .where(eq(hiddenCompanies.userId, userId)),
    resume:
      (await d.select().from(resumeSettings).where(eq(resumeSettings.userId, userId)))[0] ?? null,
    tailoredResumes: await d
      .select()
      .from(tailoredResumes)
      .where(eq(tailoredResumes.userId, userId)),
    activity: await d
      .select({ type: events.type, jobId: events.jobId, at: events.at })
      .from(events)
      .where(eq(events.userId, userId)),
  };
}

/**
 * Delete a user and everything tied to them. Accounts, sessions, profile, blocks and saved items go by
 * cascade; activity events are kept for employer stats but lose their link to the person.
 */
export async function deleteUser(userId: string): Promise<void> {
  const d = db();
  await d.transaction(async (tx) => {
    const [user] = await tx.select({ email: users.email }).from(users).where(eq(users.id, userId));
    if (!user) return;
    await tx.delete(verificationTokens).where(eq(verificationTokens.identifier, user.email));
    await tx.delete(sessions).where(eq(sessions.userId, userId));
    await tx.delete(users).where(eq(users.id, userId));
  });
}
