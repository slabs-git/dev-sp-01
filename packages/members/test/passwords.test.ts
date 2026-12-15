import { passwordLogins, users } from "@samepath/db";
import { createTestDb } from "@samepath/db/testing";
import { eq, sql } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import {
  checkPassword,
  checkPasswordLogin,
  confirmEmailForPassword,
  confirmEmailUrl,
  confirmPasswordEmail,
  getPasswordLogin,
  hashPassword,
  setPassword,
  signUpWithPassword,
  verifyPassword,
} from "../src/index.js";

describe("password hashing", () => {
  it("verifies the right password only, with a fresh salt each time", async () => {
    const a = await hashPassword("correct horse battery");
    const b = await hashPassword("correct horse battery");
    expect(a).not.toBe(b);
    expect(a).toMatch(/^scrypt\$32768\$8\$1\$/);
    expect(await verifyPassword("correct horse battery", a)).toBe(true);
    expect(await verifyPassword("correct horse batterY", a)).toBe(false);
    expect(await verifyPassword("anything", "not-a-hash")).toBe(false);
  });

  it("asks for length, not symbols", () => {
    expect(checkPassword("short")).toBe("short");
    expect(checkPassword("x".repeat(201))).toBe("long");
    expect(checkPassword("aaaaaaaaaaaa")).toBe("common");
    expect(checkPassword("Password123")).toBe("common");
    expect(checkPassword("alex.rivera", { email: "alex.rivera@example.com" })).toBe("same");
    expect(checkPassword("alexrivera1", { username: "AlexRivera1" })).toBe("same");
    expect(checkPassword("plain long words here")).toBeNull();
  });
});

const url = process.env.DATABASE_URL;
if (!url && process.env.CI) throw new Error("DATABASE_URL must be set in CI");
const testDb = url ? await createTestDb("passwords") : undefined;
afterAll(() => testDb?.close());

describe.skipIf(!testDb)("password accounts", () => {
  const db = testDb!.db;
  const pw = "a long enough password";

  beforeEach(async () => {
    await db.execute(sql`truncate users cascade`);
  });

  it("signs up, then signs in by username or email in any case", async () => {
    const made = await signUpWithPassword(db, {
      username: "Alex_R",
      email: "Alex@Example.com",
      password: pw,
    });
    expect(made.ok).toBe(true);
    const id = made.ok ? made.userId : "";
    const [u] = await db.select().from(users).where(eq(users.id, id));
    expect(u!.email).toBe("alex@example.com");
    expect(u!.emailVerified).toBeNull();
    expect(await checkPasswordLogin(db, "alex_r", pw)).toBe(id);
    expect(await checkPasswordLogin(db, " ALEX@example.com ", pw)).toBe(id);
    expect(await checkPasswordLogin(db, "alex_r", "wrong password!!")).toBeNull();
    expect(await checkPasswordLogin(db, "nobody", pw)).toBeNull();
    expect(await getPasswordLogin(db, id)).toEqual({ username: "Alex_R", emailConfirmed: false });
  });

  it("refuses taken addresses and usernames, and bad input", async () => {
    await db.insert(users).values({ email: "sam@example.com", emailVerified: new Date() });
    expect(
      await signUpWithPassword(db, { username: "sam", email: "SAM@example.com", password: pw }),
    ).toEqual({ ok: false, error: "email_taken" });
    await signUpWithPassword(db, { username: "taken", email: "a@example.com", password: pw });
    expect(
      await signUpWithPassword(db, { username: "TAKEN", email: "b@example.com", password: pw }),
    ).toEqual({ ok: false, error: "username_taken" });
    expect(
      await signUpWithPassword(db, { username: "a b", email: "c@example.com", password: pw }),
    ).toEqual({ ok: false, error: "username" });
    expect(
      await signUpWithPassword(db, { username: "okname", email: "nope", password: pw }),
    ).toEqual({ ok: false, error: "email" });
    expect(
      await signUpWithPassword(db, { username: "okname", email: "d@example.com", password: "x" }),
    ).toEqual({ ok: false, error: "short" });
  });

  it("drops a password set before the address was proven, and keeps a confirmed one", async () => {
    const made = await signUpWithPassword(db, {
      username: "squatter",
      email: "owner@example.com",
      password: pw,
    });
    const id = made.ok ? made.userId : "";
    // The real owner signs in with an email link: the squatter's password goes.
    expect(await confirmEmailForPassword(db, id)).toBe(true);
    expect(await checkPasswordLogin(db, "squatter", pw)).toBeNull();
    // Now verified, the owner sets their own password; it's kept on later link sign-ins.
    await db.update(users).set({ emailVerified: new Date() }).where(eq(users.id, id));
    expect(
      await setPassword(db, id, { username: "owner", password: "owner's own password" }),
    ).toEqual({ ok: true });
    expect(await confirmEmailForPassword(db, id)).toBe(false);
    expect(await checkPasswordLogin(db, "owner", "owner's own password")).toBe(id);
  });

  it("changes a password and username, keeping usernames unique", async () => {
    const a = await signUpWithPassword(db, { username: "first", email: "a@x.com", password: pw });
    const b = await signUpWithPassword(db, { username: "second", email: "b@x.com", password: pw });
    const idB = b.ok ? b.userId : "";
    expect(await setPassword(db, idB, { username: "FIRST", password: pw })).toEqual({
      ok: false,
      error: "username_taken",
    });
    expect(
      await setPassword(db, idB, { username: "second", password: "a brand new password" }),
    ).toEqual({ ok: true });
    expect(await checkPasswordLogin(db, "second", pw)).toBeNull();
    expect(await checkPasswordLogin(db, "second", "a brand new password")).toBe(idB);
    expect(a.ok).toBe(true);
    expect(await db.select().from(passwordLogins)).toHaveLength(2);
  });

  it("confirms an address with a signed link, which survives later link sign-ins", async () => {
    const made = await signUpWithPassword(db, { username: "conf", email: "c@x.com", password: pw });
    const id = made.ok ? made.userId : "";
    const now = new Date("2026-12-15T00:00:00Z");
    const link = new URL(confirmEmailUrl("https://s.example", { id, email: "c@x.com" }, "k", now));
    const q = Object.fromEntries(link.searchParams) as { u: string; e: string; s: string };
    const bad = { ...q, s: q.s.slice(1) + "A" };
    expect(await confirmPasswordEmail(db, bad, "k", { now })).toBe("invalid");
    expect(await confirmPasswordEmail(db, q, "other-secret", { now })).toBe("invalid");
    const late = new Date(now.getTime() + 8 * 86_400_000);
    expect(await confirmPasswordEmail(db, q, "k", { now: late })).toBe("expired");
    // Checking alone (the page a mail scanner might open) changes nothing.
    expect(await confirmPasswordEmail(db, q, "k", { now, apply: false })).toBe("valid");
    expect((await getPasswordLogin(db, id))?.emailConfirmed).toBe(false);
    expect(await confirmPasswordEmail(db, q, "k", { now })).toBe("confirmed");
    expect(await getPasswordLogin(db, id)).toEqual({ username: "conf", emailConfirmed: true });
    expect(await confirmEmailForPassword(db, id)).toBe(false);
    expect(await checkPasswordLogin(db, "conf", pw)).toBe(id);
  });
});
