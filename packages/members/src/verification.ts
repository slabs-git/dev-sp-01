/**
 * Verifying profile blocks. Two routes, so everyone has one whatever their work history:
 *
 * - Work email: a link sent to an address on a company domain. Opening it and confirming proves the
 *   person has (or had) an inbox there. Free mail domains can't prove that, so they're refused.
 * - Vouch: a link sent to someone who knows the work (colleague, manager, client, teacher...). It
 *   covers freelance, gig, volunteer and informal work, and jobs whose inbox is long gone.
 *
 * Confirming needs a deliberate button press (link scanners only GET), and the link's token is stored
 * hashed. Emails stay private: the card shows only the domain, or how the voucher knows the person.
 */
import { blockVerifications, profileBlocks, profiles, users, type Db } from "@samepath/db";
import { emailDomain, PERSONAL_DOMAINS } from "@samepath/core";
import { and, eq, gt, inArray, isNotNull, isNull, or, sql } from "drizzle-orm";
import { createHash, randomBytes } from "node:crypto";
import { z } from "zod";

export const RELATIONSHIPS = [
  "colleague",
  "manager",
  "report",
  "client",
  "teacher",
  "teammate",
  "other",
] as const;
export type Relationship = (typeof RELATIONSHIPS)[number];
export const RELATIONSHIP_LABEL: Record<Relationship, string> = {
  colleague: "Colleague",
  manager: "Manager",
  report: "Someone they managed",
  client: "Client or customer",
  teacher: "Teacher or mentor",
  teammate: "Teammate or fellow volunteer",
  other: "Someone who knows their work",
};

/** How the person asked is described to them: "listed you as their manager". */
export const RELATIONSHIP_ASKED_AS: Record<Relationship, string> = {
  colleague: "their colleague",
  manager: "their manager",
  report: "someone they managed",
  client: "a client of theirs",
  teacher: "their teacher or mentor",
  teammate: "a teammate or fellow volunteer",
  other: "someone who knows their work",
};

const WORK_EMAIL_DAYS = 7;
const VOUCH_DAYS = 30;
/** Open requests per block, so one block can't be used to send lots of mail. */
const MAX_PENDING_PER_BLOCK = 5;

const hash = (token: string) => createHash("sha256").update(token).digest("hex");
const newToken = () => randomBytes(32).toString("base64url");

const Email = z
  .string()
  .trim()
  .toLowerCase()
  .pipe(z.email("Enter an email address, like sam@company.com").max(254));

export type RequestResult =
  { ok: true; token: string; email: string; expiresAt: Date } | { ok: false; message: string };

async function ownedBlock(db: Db, userId: string, blockId: string) {
  if (!/^[0-9a-f-]{36}$/i.test(blockId)) return undefined;
  const [row] = await db
    .select({
      id: profileBlocks.id,
      title: profileBlocks.title,
      org: profileBlocks.org,
      type: profileBlocks.type,
    })
    .from(profileBlocks)
    .where(and(eq(profileBlocks.id, blockId), eq(profileBlocks.profileId, userId)));
  return row;
}

async function ownerEmail(db: Db, userId: string) {
  const [row] = await db.select({ email: users.email }).from(users).where(eq(users.id, userId));
  return row?.email.toLowerCase();
}

async function openRequests(db: Db, blockId: string, now: Date) {
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(blockVerifications)
    .where(
      and(
        eq(blockVerifications.blockId, blockId),
        isNull(blockVerifications.confirmedAt),
        isNull(blockVerifications.declinedAt),
        gt(blockVerifications.expiresAt, now),
      ),
    );
  return row?.n ?? 0;
}

/** Start a work-email check for one of the user's blocks. The caller emails the returned token. */
export async function requestWorkEmail(
  db: Db,
  userId: string,
  blockId: string,
  emailInput: string,
  now = new Date(),
): Promise<RequestResult> {
  const block = await ownedBlock(db, userId, blockId);
  if (!block) return { ok: false, message: "That milestone wasn’t found." };
  if (block.type === "break") return { ok: false, message: "Career breaks don’t need verifying." };
  const parsed = Email.safeParse(emailInput);
  if (!parsed.success)
    return { ok: false, message: parsed.error.issues[0]?.message ?? "Check the email address" };
  const email = parsed.data;
  const domain = emailDomain(email);
  if (PERSONAL_DOMAINS.has(domain)) {
    return {
      ok: false,
      message:
        "Use an address on the organization’s own domain. Personal email can’t show where you worked; ask someone to vouch instead.",
    };
  }
  if (await alreadyConfirmed(db, blockId, "work_email", domain))
    return { ok: false, message: `This milestone is already verified with ${domain}.` };
  if ((await openRequests(db, blockId, now)) >= MAX_PENDING_PER_BLOCK) {
    return {
      ok: false,
      message: "This milestone has five open requests. Wait for one to be answered.",
    };
  }
  const token = newToken();
  const expiresAt = new Date(now.getTime() + WORK_EMAIL_DAYS * 86_400_000);
  await db
    .insert(blockVerifications)
    .values({ blockId, kind: "work_email", email, domain, tokenHash: hash(token), expiresAt });
  return { ok: true, token, email, expiresAt };
}

async function alreadyConfirmed(db: Db, blockId: string, kind: "work_email", domain: string) {
  const [row] = await db
    .select({ id: blockVerifications.id })
    .from(blockVerifications)
    .where(
      and(
        eq(blockVerifications.blockId, blockId),
        eq(blockVerifications.kind, kind),
        eq(blockVerifications.domain, domain),
        isNotNull(blockVerifications.confirmedAt),
      ),
    );
  return !!row;
}

/** Ask someone to vouch for one of the user's blocks. The caller emails the returned token. */
export async function requestVouch(
  db: Db,
  userId: string,
  blockId: string,
  emailInput: string,
  relationship: string,
  now = new Date(),
): Promise<RequestResult> {
  const block = await ownedBlock(db, userId, blockId);
  if (!block) return { ok: false, message: "That milestone wasn’t found." };
  if (block.type === "break") return { ok: false, message: "Career breaks don’t need verifying." };
  const parsed = Email.safeParse(emailInput);
  if (!parsed.success)
    return { ok: false, message: parsed.error.issues[0]?.message ?? "Check the email address" };
  const email = parsed.data;
  const rel = z.enum(RELATIONSHIPS).safeParse(relationship);
  if (!rel.success) return { ok: false, message: "Choose how they know your work." };
  if (email === (await ownerEmail(db, userId)))
    return { ok: false, message: "Ask someone else. You can’t vouch for yourself." };
  // One person vouches once per profile, so every vouch on a card is a different person.
  const [asked] = await db
    .select({ id: blockVerifications.id })
    .from(blockVerifications)
    .innerJoin(profileBlocks, eq(profileBlocks.id, blockVerifications.blockId))
    .where(
      and(
        eq(profileBlocks.profileId, userId),
        eq(blockVerifications.kind, "vouch"),
        eq(blockVerifications.email, email),
        isNull(blockVerifications.declinedAt),
        or(isNotNull(blockVerifications.confirmedAt), gt(blockVerifications.expiresAt, now)),
      ),
    );
  if (asked)
    return { ok: false, message: "You’ve already asked this person. Each person can vouch once." };
  if ((await openRequests(db, blockId, now)) >= MAX_PENDING_PER_BLOCK) {
    return {
      ok: false,
      message: "This milestone has five open requests. Wait for one to be answered.",
    };
  }
  const token = newToken();
  const expiresAt = new Date(now.getTime() + VOUCH_DAYS * 86_400_000);
  await db.insert(blockVerifications).values({
    blockId,
    kind: "vouch",
    email,
    relationship: rel.data,
    tokenHash: hash(token),
    expiresAt,
  });
  return { ok: true, token, email, expiresAt };
}

export interface VerificationRequest {
  /** The block owner's id: for notifying them. Never shown on the page. */
  ownerId: string;
  kind: "work_email" | "vouch";
  status: "open" | "confirmed" | "declined" | "expired";
  domain: string | null;
  relationship: Relationship | null;
  /** The person asking, as their card names them (or their account name). */
  ownerName: string;
  block: { title: string; org: string | null; type: string; outcomes: string[] };
}

/** What the link's recipient sees before confirming. Null when the token doesn't exist. */
export async function getVerificationRequest(
  db: Db,
  token: string,
  now = new Date(),
): Promise<VerificationRequest | null> {
  if (!/^[A-Za-z0-9_-]{20,100}$/.test(token)) return null;
  const [row] = await db
    .select({
      kind: blockVerifications.kind,
      domain: blockVerifications.domain,
      relationship: blockVerifications.relationship,
      expiresAt: blockVerifications.expiresAt,
      confirmedAt: blockVerifications.confirmedAt,
      declinedAt: blockVerifications.declinedAt,
      title: profileBlocks.title,
      org: profileBlocks.org,
      type: profileBlocks.type,
      outcomes: profileBlocks.outcomes,
      ownerId: profiles.userId,
      displayName: profiles.displayName,
      name: users.name,
      deletedAt: users.deletedAt,
    })
    .from(blockVerifications)
    .innerJoin(profileBlocks, eq(profileBlocks.id, blockVerifications.blockId))
    .innerJoin(profiles, eq(profiles.userId, profileBlocks.profileId))
    .innerJoin(users, eq(users.id, profiles.userId))
    .where(eq(blockVerifications.tokenHash, hash(token)));
  if (!row || row.deletedAt) return null;
  const status = row.confirmedAt
    ? "confirmed"
    : row.declinedAt
      ? "declined"
      : row.expiresAt <= now
        ? "expired"
        : "open";
  return {
    ownerId: row.ownerId,
    kind: row.kind,
    status,
    domain: row.domain,
    relationship: (row.relationship as Relationship | null) ?? null,
    ownerName: row.displayName ?? row.name ?? "A samepath member",
    block: { title: row.title, org: row.org, type: row.type, outcomes: row.outcomes },
  };
}

/** Confirm (or decline) from the link. Only open requests change; returns the resulting status. */
export async function answerVerification(
  db: Db,
  token: string,
  answer: "confirm" | "decline",
  now = new Date(),
) {
  if (!/^[A-Za-z0-9_-]{20,100}$/.test(token)) return null;
  const set = answer === "confirm" ? { confirmedAt: now } : { declinedAt: now };
  const [row] = await db
    .update(blockVerifications)
    .set(set)
    .where(
      and(
        eq(blockVerifications.tokenHash, hash(token)),
        isNull(blockVerifications.confirmedAt),
        isNull(blockVerifications.declinedAt),
        gt(blockVerifications.expiresAt, now),
      ),
    )
    .returning({ id: blockVerifications.id });
  return row
    ? answer === "confirm"
      ? "confirmed"
      : "declined"
    : ((await getVerificationRequest(db, token, now))?.status ?? null);
}

export interface OwnerVerification {
  id: string;
  blockId: string;
  kind: "work_email" | "vouch";
  /** The owner typed this address, so they may see it. */
  email: string;
  domain: string | null;
  relationship: Relationship | null;
  status: "open" | "confirmed" | "declined" | "expired";
}

/** Every request on the user's blocks, for the profile editor. */
export async function ownerVerifications(
  db: Db,
  userId: string,
  now = new Date(),
): Promise<OwnerVerification[]> {
  const rows = await db
    .select({
      id: blockVerifications.id,
      blockId: blockVerifications.blockId,
      kind: blockVerifications.kind,
      email: blockVerifications.email,
      domain: blockVerifications.domain,
      relationship: blockVerifications.relationship,
      expiresAt: blockVerifications.expiresAt,
      confirmedAt: blockVerifications.confirmedAt,
      declinedAt: blockVerifications.declinedAt,
    })
    .from(blockVerifications)
    .innerJoin(profileBlocks, eq(profileBlocks.id, blockVerifications.blockId))
    .where(eq(profileBlocks.profileId, userId))
    .orderBy(blockVerifications.createdAt);
  return rows.map((r) => ({
    id: r.id,
    blockId: r.blockId,
    kind: r.kind,
    email: r.email,
    domain: r.domain,
    relationship: (r.relationship as Relationship | null) ?? null,
    status: r.confirmedAt
      ? "confirmed"
      : r.declinedAt
        ? "declined"
        : r.expiresAt <= now
          ? "expired"
          : "open",
  }));
}

/** Withdraw a request, or remove a confirmed verification the owner no longer wants shown. */
export async function removeVerification(db: Db, userId: string, id: string): Promise<boolean> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return false;
  const mine = db
    .select({ id: profileBlocks.id })
    .from(profileBlocks)
    .where(eq(profileBlocks.profileId, userId));
  const rows = await db
    .delete(blockVerifications)
    .where(and(eq(blockVerifications.id, id), inArray(blockVerifications.blockId, mine)))
    .returning({ id: blockVerifications.id });
  return rows.length > 0;
}
