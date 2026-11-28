/**
 * Profile photos (optional headshots). The web app resizes, crops and strips metadata before saving;
 * this module stores the result and only ever serves a photo for a card its owner made public.
 */
import { profilePhotos, profiles, users, type Db } from "@samepath/db";
import { and, asc, desc, eq, isNotNull, isNull, sql } from "drizzle-orm";
import { createHash } from "node:crypto";
import { Handle } from "./public-profile.js";

/** Largest processed image we store. The web app produces ~40 KB; this is a backstop. */
export const MAX_PHOTO_BYTES = 512 * 1024;

export async function savePhoto(
  db: Db,
  userId: string,
  image: Buffer,
  contentType = "image/jpeg",
): Promise<string> {
  if (image.byteLength === 0 || image.byteLength > MAX_PHOTO_BYTES)
    throw new Error("photo size out of range");
  const version = createHash("sha256").update(image).digest("hex").slice(0, 12);
  await db
    .insert(profilePhotos)
    .values({ userId, image, contentType, version })
    .onConflictDoUpdate({
      target: profilePhotos.userId,
      // A new photo goes back into the moderation queue.
      set: { image, contentType, version, updatedAt: new Date(), reviewedAt: null },
    });
  // Uploading again clears an earlier takedown notice.
  await db
    .update(profiles)
    .set({ photoRemovedAt: null, photoRemovedReason: null })
    .where(eq(profiles.userId, userId));
  return version;
}

export async function removePhoto(db: Db, userId: string): Promise<void> {
  await db.delete(profilePhotos).where(eq(profilePhotos.userId, userId));
}

export interface StoredPhoto {
  image: Buffer;
  contentType: string;
  version: string;
}

/** The owner's own photo (for their private preview). */
export async function ownPhoto(db: Db, userId: string): Promise<StoredPhoto | null> {
  const [row] = await db
    .select({
      image: profilePhotos.image,
      contentType: profilePhotos.contentType,
      version: profilePhotos.version,
    })
    .from(profilePhotos)
    .where(eq(profilePhotos.userId, userId));
  return row ?? null;
}

/** A photo on a public card, by handle. Null when the card is private, deleted, or has no photo. */
export async function publicPhoto(db: Db, handle: string): Promise<StoredPhoto | null> {
  const h = Handle.safeParse(handle);
  if (!h.success) return null;
  const [row] = await db
    .select({
      image: profilePhotos.image,
      contentType: profilePhotos.contentType,
      version: profilePhotos.version,
    })
    .from(profilePhotos)
    .innerJoin(profiles, eq(profiles.userId, profilePhotos.userId))
    .innerJoin(users, eq(users.id, profilePhotos.userId))
    .where(
      and(
        sql`lower(${profiles.handle}) = ${h.data}`,
        eq(profiles.isPublic, true),
        isNull(users.deletedAt),
      ),
    );
  return row ?? null;
}

/** Just the version, to build URLs without loading image bytes. */
export async function photoVersion(db: Db, userId: string): Promise<string | null> {
  const [row] = await db
    .select({ version: profilePhotos.version })
    .from(profilePhotos)
    .where(eq(profilePhotos.userId, userId));
  return row?.version ?? null;
}

// --- Moderation -------------------------------------------------------------------------------

export interface PhotoForReview {
  userId: string;
  version: string;
  uploadedAt: Date;
  reviewedAt: Date | null;
  name: string;
  handle: string | null;
  isPublic: boolean;
}

/** Photos for the admin queue: unreviewed first (oldest first, so nothing waits forever), then recent reviewed ones. */
export async function photosForReview(
  db: Db,
  { reviewed = false, limit = 60 } = {},
): Promise<PhotoForReview[]> {
  const rows = await db
    .select({
      userId: profilePhotos.userId,
      version: profilePhotos.version,
      uploadedAt: profilePhotos.updatedAt,
      reviewedAt: profilePhotos.reviewedAt,
      displayName: profiles.displayName,
      accountName: users.name,
      email: users.email,
      handle: profiles.handle,
      isPublic: profiles.isPublic,
    })
    .from(profilePhotos)
    .innerJoin(users, eq(users.id, profilePhotos.userId))
    .leftJoin(profiles, eq(profiles.userId, profilePhotos.userId))
    .where(
      and(
        isNull(users.deletedAt),
        reviewed ? isNotNull(profilePhotos.reviewedAt) : isNull(profilePhotos.reviewedAt),
      ),
    )
    .orderBy(reviewed ? desc(profilePhotos.reviewedAt) : asc(profilePhotos.updatedAt))
    .limit(limit);
  return rows.map((r) => ({
    userId: r.userId,
    version: r.version,
    uploadedAt: r.uploadedAt,
    reviewedAt: r.reviewedAt,
    name: r.displayName ?? r.accountName ?? r.email,
    handle: r.handle,
    isPublic: r.isPublic ?? false,
  }));
}

/** Any user's photo, for the admin console only (callers must check the admin role). */
export async function photoForAdmin(db: Db, userId: string): Promise<StoredPhoto | null> {
  if (!/^[0-9a-f-]{36}$/i.test(userId)) return null;
  return ownPhoto(db, userId);
}

/** Mark a photo as fine. Only the version the admin looked at is approved, never a newer upload. */
export async function approvePhoto(
  db: Db,
  userId: string,
  version: string,
  now = new Date(),
): Promise<boolean> {
  if (!/^[0-9a-f-]{36}$/i.test(userId)) return false;
  const rows = await db
    .update(profilePhotos)
    .set({ reviewedAt: now })
    .where(and(eq(profilePhotos.userId, userId), eq(profilePhotos.version, version)))
    .returning({ userId: profilePhotos.userId });
  return rows.length > 0;
}

/** Take a photo down. The card falls back to initials and the owner sees the reason on their profile. */
export async function takeDownPhoto(
  db: Db,
  userId: string,
  reason: string,
  now = new Date(),
): Promise<boolean> {
  if (!/^[0-9a-f-]{36}$/i.test(userId)) return false;
  const note = reason.trim().slice(0, 200) || "It didn’t meet the photo guidelines.";
  const rows = await db
    .delete(profilePhotos)
    .where(eq(profilePhotos.userId, userId))
    .returning({ userId: profilePhotos.userId });
  if (!rows.length) return false;
  await db
    .update(profiles)
    .set({ photoRemovedAt: now, photoRemovedReason: note })
    .where(eq(profiles.userId, userId));
  return true;
}

/** The takedown notice the owner sees, if their last photo was removed. */
export async function photoRemovalNotice(
  db: Db,
  userId: string,
): Promise<{ at: Date; reason: string } | null> {
  const [row] = await db
    .select({ at: profiles.photoRemovedAt, reason: profiles.photoRemovedReason })
    .from(profiles)
    .where(eq(profiles.userId, userId));
  return row?.at ? { at: row.at, reason: row.reason ?? "" } : null;
}

/** How many photos wait for review (admin overview). */
export async function unreviewedPhotoCount(db: Db): Promise<number> {
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(profilePhotos)
    .where(isNull(profilePhotos.reviewedAt));
  return row?.n ?? 0;
}
