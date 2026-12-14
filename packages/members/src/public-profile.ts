import { profilePhotos, profiles, users, type Db } from "@samepath/db";
import { and, eq, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import { CARD_FINISHES, type CardFinish } from "./card.js";
import { cleanFlair, FLAIR_IDS, MAX_FLAIR, type FlairId } from "./flair.js";
import { getProfile, type Profile } from "./profile.js";

/** Handles that would collide with site routes or impersonate the service. */
const RESERVED = new Set([
  "admin",
  "api",
  "account",
  "alerts",
  "browse",
  "companies",
  "employers",
  "jobs",
  "p",
  "privacy",
  "profile",
  "saved",
  "signin",
  "signout",
  "terms",
  "help",
  "support",
  "about",
  "samepath",
  "staff",
  "team",
  "official",
  "root",
  "null",
  "undefined",
  "settings",
  "login",
  "logout",
  "security",
  "abuse",
  "legal",
  "press",
]);

export const Handle = z
  .string()
  .trim()
  .toLowerCase()
  .min(3, "Handles are 3 to 30 characters")
  .max(30, "Handles are 3 to 30 characters")
  .regex(
    /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/,
    "Use lowercase letters, numbers and single hyphens, like alex-rivera",
  )
  .refine((h) => !h.includes("--"), "Use single hyphens, like alex-rivera")
  .refine((h) => !RESERVED.has(h), "That handle is reserved. Try another.");

export const PublicSettingsInput = z
  .object({
    isPublic: z.boolean().default(false),
    handle: z.string().optional().default(""),
    displayName: z
      .string()
      .trim()
      .max(60, "Keep your name under 60 characters")
      .optional()
      .default(""),
    isIndexable: z.boolean().default(false),
    cardFinish: z.enum(CARD_FINISHES).default("fern"),
    flair: z
      .array(z.enum(FLAIR_IDS))
      .max(MAX_FLAIR, `Pick up to ${String(MAX_FLAIR)} flair`)
      .default([]),
  })
  .superRefine((v, ctx) => {
    if (!v.isPublic && !v.handle) return;
    const h = Handle.safeParse(v.handle);
    if (!h.success)
      ctx.addIssue({
        code: "custom",
        path: ["handle"],
        message: h.error.issues[0]?.message ?? "Check your handle",
      });
    if (v.isPublic && v.displayName.length < 2)
      ctx.addIssue({
        code: "custom",
        path: ["displayName"],
        message: "Add the name to show on your card",
      });
  });
export type PublicSettingsInput = z.input<typeof PublicSettingsInput>;

export interface PublicSettings {
  isPublic: boolean;
  handle: string | null;
  displayName: string;
  isIndexable: boolean;
  cardFinish: CardFinish;
  flair: FlairId[];
}

const finish = (v: string): CardFinish =>
  (CARD_FINISHES as readonly string[]).includes(v) ? (v as CardFinish) : "fern";

export async function getPublicSettings(db: Db, userId: string): Promise<PublicSettings> {
  const [row] = await db
    .select({
      isPublic: profiles.isPublic,
      handle: profiles.handle,
      displayName: profiles.displayName,
      isIndexable: profiles.isIndexable,
      cardFinish: profiles.cardFinish,
      flair: profiles.flair,
      name: users.name,
    })
    .from(users)
    .leftJoin(profiles, eq(profiles.userId, users.id))
    .where(eq(users.id, userId));
  return {
    isPublic: row?.isPublic ?? false,
    handle: row?.handle ?? null,
    displayName: row?.displayName ?? row?.name ?? "",
    isIndexable: row?.isIndexable ?? false,
    cardFinish: finish(row?.cardFinish ?? "fern"),
    flair: cleanFlair(row?.flair ?? []),
  };
}

export type SaveSettingsResult = { ok: true } | { ok: false; field: string; message: string };

/** Save public-card settings. A handle can be claimed once; it frees up if its owner changes it. */
export async function updatePublicSettings(
  db: Db,
  userId: string,
  input: PublicSettingsInput,
): Promise<SaveSettingsResult> {
  const parsed = PublicSettingsInput.safeParse(input);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return {
      ok: false,
      field: String(issue?.path[0] ?? ""),
      message: issue?.message ?? "Check the form",
    };
  }
  const v = parsed.data;
  const handle = v.handle ? Handle.parse(v.handle) : null;
  if (handle) {
    const [taken] = await db
      .select({ userId: profiles.userId })
      .from(profiles)
      .where(and(sql`lower(${profiles.handle}) = ${handle}`, sql`${profiles.userId} <> ${userId}`));
    if (taken) return { ok: false, field: "handle", message: "That handle is taken. Try another." };
  }
  const values = {
    handle,
    displayName: v.displayName || null,
    isPublic: v.isPublic,
    isIndexable: v.isPublic && v.isIndexable,
    cardFinish: v.cardFinish,
    flair: [...new Set(v.flair)],
  };
  try {
    await db
      .insert(profiles)
      .values({ userId, ...values })
      .onConflictDoUpdate({ target: profiles.userId, set: { ...values, updatedAt: new Date() } });
  } catch (err) {
    // Two people racing for the same handle: the unique index decides.
    if (
      String(
        (err as { cause?: { code?: string } }).cause?.code ?? (err as { code?: string }).code,
      ) === "23505"
    ) {
      return { ok: false, field: "handle", message: "That handle is taken. Try another." };
    }
    throw err;
  }
  return { ok: true };
}

/**
 * What a public card shows. Deliberately excludes email, salary floor and recruiter visibility.
 * Null unless the owner turned the public profile on (and hasn't deleted their account).
 */
export interface PublicProfile {
  handle: string;
  displayName: string;
  headline: string;
  targetTitles: string[];
  locations: string[];
  remotePref: Profile["remotePref"];
  blocks: Profile["blocks"];
  cardFinish: CardFinish;
  /** Flair ids, at most three, in the owner's order. */
  flair: FlairId[];
  isIndexable: boolean;
  memberSince: Date;
  /** Set when there is a headshot: the version for its URL (/p/<handle>/photo?v=...). */
  photoVersion: string | null;
}

export async function getPublicProfile(db: Db, handle: string): Promise<PublicProfile | null> {
  const h = Handle.safeParse(handle);
  if (!h.success) return null;
  const [row] = await db
    .select({
      userId: profiles.userId,
      handle: profiles.handle,
      displayName: profiles.displayName,
      isIndexable: profiles.isIndexable,
      cardFinish: profiles.cardFinish,
      flair: profiles.flair,
      createdAt: users.createdAt,
      photoVersion: profilePhotos.version,
    })
    .from(profiles)
    .innerJoin(users, eq(users.id, profiles.userId))
    .leftJoin(profilePhotos, eq(profilePhotos.userId, profiles.userId))
    .where(
      and(
        sql`lower(${profiles.handle}) = ${h.data}`,
        eq(profiles.isPublic, true),
        isNull(users.deletedAt),
      ),
    );
  if (!row?.handle) return null;
  const p = await getProfile(db, row.userId);
  return {
    handle: row.handle,
    displayName: row.displayName ?? row.handle,
    headline: p.headline,
    targetTitles: p.targetTitles,
    locations: p.locations,
    remotePref: p.remotePref,
    blocks: p.blocks,
    cardFinish: finish(row.cardFinish),
    flair: cleanFlair(row.flair),
    isIndexable: row.isIndexable,
    memberSince: row.createdAt,
    photoVersion: row.photoVersion,
  };
}

/** Public, indexable profiles for the sitemap. */
export async function indexableHandles(
  db: Db,
  limit = 10_000,
): Promise<{ handle: string; updatedAt: Date }[]> {
  const rows = await db
    .select({ handle: profiles.handle, updatedAt: profiles.updatedAt })
    .from(profiles)
    .innerJoin(users, eq(users.id, profiles.userId))
    .where(
      and(eq(profiles.isPublic, true), eq(profiles.isIndexable, true), isNull(users.deletedAt)),
    )
    .limit(limit);
  return rows.filter((r): r is { handle: string; updatedAt: Date } => r.handle !== null);
}
