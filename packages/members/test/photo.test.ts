import { users } from "@samepath/db";
import { createTestDb } from "@samepath/db/testing";
import { eq, sql } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import {
  getPublicProfile,
  MAX_PHOTO_BYTES,
  ownPhoto,
  photoVersion,
  publicPhoto,
  removePhoto,
  savePhoto,
  updatePublicSettings,
} from "../src/index.js";

const url = process.env.DATABASE_URL;
if (!url && process.env.CI) throw new Error("DATABASE_URL must be set in CI");
const testDb = url ? await createTestDb("photos") : undefined;
afterAll(() => testDb?.close());

describe.skipIf(!testDb)("profile photos", () => {
  const db = testDb!.db;
  let alex: string;
  const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);

  beforeEach(async () => {
    await db.execute(sql`truncate users cascade`);
    const [a] = await db.insert(users).values({ email: "alex@example.com" }).returning();
    alex = a!.id;
  });

  it("stores, versions, replaces and removes a photo", async () => {
    expect(await photoVersion(db, alex)).toBeNull();
    const v1 = await savePhoto(db, alex, jpeg);
    expect(v1).toMatch(/^[0-9a-f]{12}$/);
    expect(await ownPhoto(db, alex)).toEqual({
      image: jpeg,
      contentType: "image/jpeg",
      version: v1,
    });
    const v2 = await savePhoto(db, alex, Buffer.concat([jpeg, Buffer.from([4])]));
    expect(v2).not.toBe(v1);
    expect(await photoVersion(db, alex)).toBe(v2);
    await removePhoto(db, alex);
    expect(await ownPhoto(db, alex)).toBeNull();
  });

  it("refuses empty or oversized images", async () => {
    await expect(savePhoto(db, alex, Buffer.alloc(0))).rejects.toThrow("photo size");
    await expect(savePhoto(db, alex, Buffer.alloc(MAX_PHOTO_BYTES + 1))).rejects.toThrow(
      "photo size",
    );
  });

  it("serves a photo publicly only while the card is public and the account exists", async () => {
    const v = await savePhoto(db, alex, jpeg);
    await updatePublicSettings(db, alex, { isPublic: false, handle: "alex", displayName: "Alex" });
    expect(await publicPhoto(db, "alex")).toBeNull();

    await updatePublicSettings(db, alex, { isPublic: true, handle: "alex", displayName: "Alex" });
    expect(await publicPhoto(db, "ALEX")).toMatchObject({ version: v });
    expect(await getPublicProfile(db, "alex")).toMatchObject({ photoVersion: v });
    expect(await publicPhoto(db, "../x")).toBeNull();

    await db.update(users).set({ deletedAt: new Date() }).where(eq(users.id, alex));
    expect(await publicPhoto(db, "alex")).toBeNull();
  });

  it("leaves photoVersion null on cards without a photo", async () => {
    await updatePublicSettings(db, alex, { isPublic: true, handle: "alex", displayName: "Alex" });
    expect(await getPublicProfile(db, "alex")).toMatchObject({ photoVersion: null });
  });
});
