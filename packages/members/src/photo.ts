/**
 * Profile photos (optional headshots). The web app resizes, crops and strips metadata before saving;
 * this module stores the result and only ever serves a photo for a card its owner made public.
 */
import { profilePhotos, profiles, users, type Db } from "@samepath/db";
import { and, eq, isNull, sql } from "drizzle-orm";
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
      set: { image, contentType, version, updatedAt: new Date() },
    });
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
