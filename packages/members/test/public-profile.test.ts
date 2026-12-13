import { users } from "@samepath/db";
import { createTestDb } from "@samepath/db/testing";
import { eq, sql } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import {
  addBlock,
  getPublicProfile,
  getPublicSettings,
  Handle,
  indexableHandles,
  updateProfile,
  updatePublicSettings,
} from "../src/index.js";

const url = process.env.DATABASE_URL;
if (!url && process.env.CI) throw new Error("DATABASE_URL must be set in CI");
const testDb = url ? await createTestDb("public_profiles") : undefined;
afterAll(() => testDb?.close());

describe("handles", () => {
  it("accepts lowercase slugs and normalizes case", () => {
    expect(Handle.parse("Alex-Rivera")).toBe("alex-rivera");
    expect(Handle.parse("  dev42 ")).toBe("dev42");
  });

  it.each([
    ["ab", "3 to 30"],
    ["a".repeat(31), "3 to 30"],
    ["-alex", "single hyphens"],
    ["alex-", "single hyphens"],
    ["al--ex", "single hyphens"],
    ["alex_r", "single hyphens"],
    ["admin", "reserved"],
    ["samepath", "reserved"],
  ])("rejects %s", (h, msg) => {
    const r = Handle.safeParse(h);
    expect(r.success).toBe(false);
    expect(r.error?.issues[0]?.message).toContain(msg);
  });
});

describe.skipIf(!testDb)("public profiles", () => {
  const db = testDb!.db;
  let alex: string;
  let sam: string;

  beforeEach(async () => {
    await db.execute(sql`truncate users cascade`);
    const [a, s] = await db
      .insert(users)
      .values([{ email: "alex@example.com", name: "Alex Rivera" }, { email: "sam@example.com" }])
      .returning();
    alex = a!.id;
    sam = s!.id;
  });

  it("defaults to private, with the account name as the display name", async () => {
    expect(await getPublicSettings(db, alex)).toEqual({
      isPublic: false,
      handle: null,
      displayName: "Alex Rivera",
      isIndexable: false,
      cardFinish: "fern",
      flair: [],
    });
    expect(await getPublicSettings(db, sam)).toMatchObject({ displayName: "" });
  });

  it("publishes a card that never carries private fields", async () => {
    await updateProfile(db, alex, {
      headline: "Data engineer",
      salaryFloor: "180000",
      visibleToRecruiters: true,
      locations: "Denver",
    });
    await addBlock(db, alex, {
      type: "experience",
      title: "Data Engineer",
      org: "Acme",
      start: "2020-01",
      outcomes: "Cut cost 38%",
      skills: "Python, SQL",
    });
    expect(await getPublicProfile(db, "alex-rivera")).toBeNull();

    expect(
      await updatePublicSettings(db, alex, {
        isPublic: true,
        handle: "Alex-Rivera",
        displayName: "Alex R.",
        cardFinish: "ochre",
      }),
    ).toEqual({ ok: true });
    const card = await getPublicProfile(db, "ALEX-RIVERA");
    expect(card).toMatchObject({
      handle: "alex-rivera",
      displayName: "Alex R.",
      headline: "Data engineer",
      cardFinish: "ochre",
      isIndexable: false,
      locations: ["Denver"],
    });
    expect(card?.blocks).toHaveLength(1);
    const json = JSON.stringify(card);
    expect(json).not.toContain("180000");
    expect(json).not.toContain("alex@example.com");
    expect(card).not.toHaveProperty("salaryFloor");
    expect(card).not.toHaveProperty("visibleToRecruiters");
  });

  it("requires a handle and a name to go public", async () => {
    expect(
      await updatePublicSettings(db, alex, { isPublic: true, handle: "", displayName: "Alex" }),
    ).toMatchObject({ ok: false, field: "handle" });
    expect(
      await updatePublicSettings(db, alex, { isPublic: true, handle: "alex", displayName: "A" }),
    ).toMatchObject({ ok: false, field: "displayName" });
    expect(
      await updatePublicSettings(db, alex, { isPublic: false, handle: "", displayName: "" }),
    ).toEqual({ ok: true });
  });

  it("gives each handle to one person, and frees it when changed", async () => {
    await updatePublicSettings(db, alex, { isPublic: true, handle: "alex", displayName: "Alex" });
    expect(
      await updatePublicSettings(db, sam, { isPublic: true, handle: "ALEX", displayName: "Sam" }),
    ).toEqual({ ok: false, field: "handle", message: "That handle is taken. Try another." });
    // Re-saving your own handle is fine.
    expect(
      await updatePublicSettings(db, alex, { isPublic: true, handle: "alex", displayName: "Alex" }),
    ).toEqual({ ok: true });
    await updatePublicSettings(db, alex, { isPublic: true, handle: "alex-r", displayName: "Alex" });
    expect(
      await updatePublicSettings(db, sam, { isPublic: true, handle: "alex", displayName: "Sam" }),
    ).toEqual({ ok: true });
  });

  it("only lists public, indexable, live profiles in the sitemap", async () => {
    await updatePublicSettings(db, alex, {
      isPublic: true,
      handle: "alex",
      displayName: "Alex",
      isIndexable: true,
    });
    await updatePublicSettings(db, sam, { isPublic: true, handle: "sam", displayName: "Sam" });
    expect((await indexableHandles(db)).map((r) => r.handle)).toEqual(["alex"]);

    // Turning the card off also turns indexing off.
    await updatePublicSettings(db, alex, {
      isPublic: false,
      handle: "alex",
      displayName: "Alex",
      isIndexable: true,
    });
    expect(await getPublicSettings(db, alex)).toMatchObject({
      isPublic: false,
      isIndexable: false,
    });
    expect(await indexableHandles(db)).toEqual([]);
  });

  it("hides cards of deleted accounts and ignores malformed handles", async () => {
    await updatePublicSettings(db, alex, {
      isPublic: true,
      handle: "alex",
      displayName: "Alex",
      isIndexable: true,
    });
    await db.update(users).set({ deletedAt: new Date() }).where(eq(users.id, alex));
    expect(await getPublicProfile(db, "alex")).toBeNull();
    expect(await indexableHandles(db)).toEqual([]);
    expect(await getPublicProfile(db, "../etc")).toBeNull();
  });

  it("keeps up to three known flair on the public card", async () => {
    expect(
      await updatePublicSettings(db, alex, {
        isPublic: true,
        handle: "alex",
        displayName: "Alex",
        flair: ["career-changer", "mentor"],
      }),
    ).toEqual({ ok: true });
    expect(await getPublicProfile(db, "alex")).toMatchObject({
      flair: ["career-changer", "mentor"],
    });
    expect(
      await updatePublicSettings(db, alex, {
        isPublic: true,
        handle: "alex",
        displayName: "Alex",
        flair: ["mentor", "writer", "builder", "self-taught"],
      }),
    ).toMatchObject({ ok: false, field: "flair" });
    expect(
      await updatePublicSettings(db, alex, {
        isPublic: true,
        handle: "alex",
        displayName: "Alex",
        // @ts-expect-error: not a flair id
        flair: ["call-me-555"],
      }),
    ).toMatchObject({ ok: false, field: "flair" });
  });
});
