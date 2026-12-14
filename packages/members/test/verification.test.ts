import { users } from "@samepath/db";
import { createTestDb } from "@samepath/db/testing";
import { sql } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import {
  addBlock,
  answerVerification,
  getProfile,
  getPublicProfile,
  getVerificationRequest,
  ownerVerifications,
  removeVerification,
  requestVouch,
  requestWorkEmail,
  updatePublicSettings,
} from "../src/index.js";

const url = process.env.DATABASE_URL;
if (!url && process.env.CI) throw new Error("DATABASE_URL must be set in CI");
const testDb = url ? await createTestDb("verification") : undefined;
afterAll(() => testDb?.close());

const NOW = new Date("2026-11-28T12:00:00Z");
const later = (days: number) => new Date(NOW.getTime() + days * 86_400_000);

describe.skipIf(!testDb)("block verification", () => {
  const db = testDb!.db;
  let alex: string;
  let sam: string;
  let job: string;
  let project: string;
  let gap: string;

  beforeEach(async () => {
    await db.execute(sql`truncate users cascade`);
    const [a, s] = await db
      .insert(users)
      .values([{ email: "alex@example.com", name: "Alex Rivera" }, { email: "sam@example.com" }])
      .returning();
    alex = a!.id;
    sam = s!.id;
    job = await addBlock(db, alex, { title: "Support Lead", org: "Acme" });
    project = await addBlock(db, alex, { type: "project", title: "Community garden app" });
    gap = await addBlock(db, alex, { type: "break", title: "Caring for family" });
  });

  it("verifies a block by work email and shows only the domain", async () => {
    const req = await requestWorkEmail(db, alex, job, " Alex.R@Acme.COM ", NOW);
    expect(req).toMatchObject({ ok: true, email: "alex.r@acme.com", expiresAt: later(7) });
    if (!req.ok) return;
    expect(await getVerificationRequest(db, req.token, NOW)).toMatchObject({
      kind: "work_email",
      status: "open",
      domain: "acme.com",
      ownerName: "Alex Rivera",
      block: { title: "Support Lead", org: "Acme" },
    });
    expect((await getProfile(db, alex)).blocks[0]?.verified).toEqual({ domains: [], vouches: [] });

    expect(await answerVerification(db, req.token, "confirm", NOW)).toBe("confirmed");
    // A second press changes nothing.
    expect(await answerVerification(db, req.token, "decline", NOW)).toBe("confirmed");
    expect((await getProfile(db, alex)).blocks[0]?.verified).toEqual({
      domains: ["acme.com"],
      vouches: [],
    });

    await updatePublicSettings(db, alex, { isPublic: true, handle: "alex", displayName: "Alex" });
    const card = JSON.stringify(await getPublicProfile(db, "alex"));
    expect(card).toContain("acme.com");
    expect(card).not.toContain("alex.r@");

    expect(await requestWorkEmail(db, alex, job, "other@acme.com", NOW)).toMatchObject({
      ok: false,
      message: "This milestone is already verified with acme.com.",
    });
  });

  it("refuses personal email, other people's blocks and career breaks", async () => {
    const personal = await requestWorkEmail(db, alex, job, "alex@gmail.com", NOW);
    expect(personal.ok ? "" : personal.message).toMatch(/vouch instead/);
    expect(await requestWorkEmail(db, alex, job, "not an email", NOW)).toMatchObject({ ok: false });
    expect(await requestWorkEmail(db, sam, job, "sam@acme.com", NOW)).toEqual({
      ok: false,
      message: "That milestone wasn’t found.",
    });
    expect(await requestWorkEmail(db, alex, "not-a-uuid", "a@acme.com", NOW)).toMatchObject({
      ok: false,
    });
    expect(await requestWorkEmail(db, alex, gap, "a@acme.com", NOW)).toEqual({
      ok: false,
      message: "Career breaks don’t need verifying.",
    });
    expect(await requestVouch(db, alex, gap, "pat@example.org", "colleague", NOW)).toMatchObject({
      ok: false,
    });
  });

  it("collects vouches from different people, never from yourself", async () => {
    const v = await requestVouch(db, alex, project, "Pat@Example.org", "client", NOW);
    expect(v).toMatchObject({ ok: true, email: "pat@example.org", expiresAt: later(30) });
    expect(await requestVouch(db, alex, job, "pat@example.org", "colleague", NOW)).toEqual({
      ok: false,
      message: "You’ve already asked this person. Each person can vouch once.",
    });
    expect(await requestVouch(db, alex, job, "ALEX@example.com", "colleague", NOW)).toEqual({
      ok: false,
      message: "Ask someone else. You can’t vouch for yourself.",
    });
    expect(await requestVouch(db, alex, job, "kim@example.org", "best friend", NOW)).toEqual({
      ok: false,
      message: "Choose how they know your work.",
    });
    if (!v.ok) return;
    expect(await answerVerification(db, v.token, "confirm", NOW)).toBe("confirmed");
    expect((await getProfile(db, alex)).blocks[1]?.verified).toEqual({
      domains: [],
      vouches: ["client"],
    });
  });

  it("lets the recipient decline, and lets a declined person be asked again", async () => {
    const v = await requestVouch(db, alex, job, "kim@example.org", "manager", NOW);
    if (!v.ok) throw new Error("expected ok");
    expect(await answerVerification(db, v.token, "decline", NOW)).toBe("declined");
    expect((await getProfile(db, alex)).blocks[0]?.verified.vouches).toEqual([]);
    expect(await requestVouch(db, alex, job, "kim@example.org", "manager", NOW)).toMatchObject({
      ok: true,
    });
  });

  it("expires links and ignores unknown tokens", async () => {
    const v = await requestVouch(db, alex, job, "kim@example.org", "manager", NOW);
    if (!v.ok) throw new Error("expected ok");
    expect(await answerVerification(db, v.token, "confirm", later(31))).toBe("expired");
    expect(await getVerificationRequest(db, v.token, later(31))).toMatchObject({
      status: "expired",
    });
    expect(await getVerificationRequest(db, "x".repeat(43), NOW)).toBeNull();
    expect(await getVerificationRequest(db, "bad token!", NOW)).toBeNull();
    expect(await answerVerification(db, "bad token!", "confirm", NOW)).toBeNull();
    // Once expired, the same person can be asked again.
    expect(
      await requestVouch(db, alex, project, "kim@example.org", "manager", later(31)),
    ).toMatchObject({ ok: true });
  });

  it("caps open requests per block", async () => {
    for (let i = 0; i < 5; i++)
      expect(
        await requestVouch(db, alex, job, `p${i}@example.org`, "colleague", NOW),
      ).toMatchObject({ ok: true });
    const sixth = await requestVouch(db, alex, job, "p5@example.org", "colleague", NOW);
    expect(sixth.ok ? "" : sixth.message).toMatch(/five open requests/);
    expect(await requestWorkEmail(db, alex, job, "a@acme.com", NOW)).toMatchObject({ ok: false });
  });

  it("lists the owner's requests and lets them withdraw one", async () => {
    await requestWorkEmail(db, alex, job, "a@acme.com", NOW);
    const v = await requestVouch(db, alex, project, "kim@example.org", "teacher", NOW);
    if (!v.ok) throw new Error("expected ok");
    await answerVerification(db, v.token, "confirm", NOW);
    const mine = await ownerVerifications(db, alex, NOW);
    expect(mine.map((m) => [m.kind, m.status, m.email])).toEqual([
      ["work_email", "open", "a@acme.com"],
      ["vouch", "confirmed", "kim@example.org"],
    ]);
    expect(await ownerVerifications(db, sam, NOW)).toEqual([]);
    expect(await removeVerification(db, sam, mine[1]!.id)).toBe(false);
    expect(await removeVerification(db, alex, "nope")).toBe(false);
    expect(await removeVerification(db, alex, mine[1]!.id)).toBe(true);
    expect((await getProfile(db, alex)).blocks[1]?.verified.vouches).toEqual([]);
  });

  it("hides requests for deleted accounts", async () => {
    const v = await requestVouch(db, alex, job, "kim@example.org", "manager", NOW);
    if (!v.ok) throw new Error("expected ok");
    await db
      .update(users)
      .set({ deletedAt: NOW })
      .where(sql`${users.id} = ${alex}`);
    expect(await getVerificationRequest(db, v.token, NOW)).toBeNull();
  });
});
