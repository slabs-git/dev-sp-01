import { passwordLogins, users, type Db } from "@samepath/db";
import { and, eq, isNull, sql } from "drizzle-orm";
import {
  createHmac,
  randomBytes,
  scrypt as scryptCb,
  timingSafeEqual,
  type ScryptOptions,
} from "node:crypto";
import { z } from "zod";

/**
 * Username-and-password sign-in. Hashes use scrypt from Node itself (no native add-ons), with a
 * per-password salt; the parameters travel inside each stored hash so they can be raised later
 * without breaking old passwords.
 */

const N = 2 ** 15;
const R = 8;
const P = 1;
const KEY_LEN = 32;

function scrypt(password: string, salt: Buffer, n: number, r: number, p: number) {
  const options: ScryptOptions = { N: n, r, p, maxmem: 128 * n * r * 2 };
  return new Promise<Buffer>((resolve, reject) => {
    scryptCb(password.normalize("NFKC"), salt, KEY_LEN, options, (err, key) => {
      if (err) reject(err);
      else resolve(key);
    });
  });
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await scrypt(password, salt, N, R, P);
  return ["scrypt", N, R, P, salt.toString("base64url"), key.toString("base64url")].join("$");
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [kind, n, r, p, salt, hash] = stored.split("$");
  if (kind !== "scrypt" || !n || !r || !p || !salt || !hash) return false;
  const expected = Buffer.from(hash, "base64url");
  const key = await scrypt(password, Buffer.from(salt, "base64url"), +n, +r, +p);
  return key.length === expected.length && timingSafeEqual(key, expected);
}

// Checked against when nobody has the login typed, so a wrong username takes as long as a
// wrong password and the timing doesn't say which usernames exist.
let dummy: Promise<string> | undefined;

export const MIN_PASSWORD = 10;
export const MAX_PASSWORD = 200;

export const Username = z
  .string()
  .trim()
  .regex(/^[A-Za-z0-9][A-Za-z0-9_.-]{2,29}$/);

const Email = z.email().max(254);

export type PasswordProblem = "short" | "long" | "common" | "same";

/** A plain-language check, in line with NIST 800-63B: length over composition rules. */
export function checkPassword(
  password: string,
  avoid: { email?: string; username?: string } = {},
): PasswordProblem | null {
  if (password.length < MIN_PASSWORD) return "short";
  if (password.length > MAX_PASSWORD) return "long";
  const lower = password.toLowerCase();
  if (/^(.)\1+$/.test(password) || COMMON.has(lower)) return "common";
  const local = avoid.email?.split("@")[0]?.toLowerCase();
  if (lower === avoid.email?.toLowerCase() || lower === local) return "same";
  if (avoid.username && lower === avoid.username.toLowerCase()) return "same";
  return null;
}

const COMMON = new Set([
  "1234567890",
  "12345678910",
  "0123456789",
  "qwertyuiop",
  "password12",
  "password123",
  "password1234",
  "passw0rd123",
  "iloveyou12",
  "letmein123",
  "samepath123",
  "1q2w3e4r5t",
  "qwerty1234",
  "abcdefghij",
  "abcd123456",
]);

export type SignUpResult =
  | { ok: true; userId: string }
  | { ok: false; error: "username" | "email" | PasswordProblem | "email_taken" | "username_taken" };

/**
 * Make a new account with a username and password. An address that already has an account is
 * refused rather than given a password, since nothing here proves the person owns it.
 */
export async function signUpWithPassword(
  db: Db,
  input: { username: string; email: string; password: string; name?: string },
): Promise<SignUpResult> {
  const username = Username.safeParse(input.username);
  if (!username.success) return { ok: false, error: "username" };
  const email = Email.safeParse(input.email.trim().toLowerCase());
  if (!email.success) return { ok: false, error: "email" };
  const problem = checkPassword(input.password, { email: email.data, username: username.data });
  if (problem) return { ok: false, error: problem };
  const passwordHash = await hashPassword(input.password);
  try {
    return await db.transaction(async (tx) => {
      const [taken] = await tx
        .select({ id: users.id })
        .from(users)
        .where(sql`lower(${users.email}) = ${email.data}`);
      if (taken) return { ok: false, error: "email_taken" } as const;
      if (await usernameTaken(tx as unknown as Db, username.data))
        return { ok: false, error: "username_taken" } as const;
      const [user] = await tx
        .insert(users)
        .values({ email: email.data, name: input.name?.trim() || null })
        .returning({ id: users.id });
      if (!user) throw new Error("user insert returned no row");
      await tx
        .insert(passwordLogins)
        .values({ userId: user.id, username: username.data, passwordHash });
      return { ok: true, userId: user.id } as const;
    });
  } catch (err) {
    // Two sign-ups racing for the same address or username: the unique indexes decide.
    if (/users_email_key/.test(String(err))) return { ok: false, error: "email_taken" };
    if (/password_logins_username_key/.test(String(err)))
      return { ok: false, error: "username_taken" };
    throw err;
  }
}

async function usernameTaken(db: Db, username: string, exceptUserId?: string) {
  const [row] = await db
    .select({ userId: passwordLogins.userId })
    .from(passwordLogins)
    .where(sql`lower(${passwordLogins.username}) = ${username.toLowerCase()}`);
  return !!row && row.userId !== exceptUserId;
}

/** The user a username (or email address) and password belong to, or null. */
export async function checkPasswordLogin(
  db: Db,
  login: string,
  password: string,
): Promise<string | null> {
  const key = login.trim().toLowerCase();
  if (!key || password.length > MAX_PASSWORD) return null;
  const match = key.includes("@")
    ? sql`lower(${users.email}) = ${key}`
    : sql`lower(${passwordLogins.username}) = ${key}`;
  const [row] = await db
    .select({ userId: passwordLogins.userId, hash: passwordLogins.passwordHash })
    .from(passwordLogins)
    .innerJoin(users, eq(users.id, passwordLogins.userId))
    .where(and(match, isNull(users.deletedAt)));
  if (!row) {
    await verifyPassword(password, await (dummy ??= hashPassword("not-a-real-password")));
    return null;
  }
  return (await verifyPassword(password, row.hash)) ? row.userId : null;
}

export async function getPasswordLogin(db: Db, userId: string) {
  const [row] = await db
    .select({ username: passwordLogins.username, emailConfirmed: passwordLogins.emailConfirmed })
    .from(passwordLogins)
    .where(eq(passwordLogins.userId, userId));
  return row ?? null;
}

export type SetPasswordResult =
  { ok: true } | { ok: false; error: "username" | "username_taken" | PasswordProblem };

/**
 * Add or change a signed-in person's username and password. Their address counts as confirmed
 * once they have signed in with an email link or Google, LinkedIn or X.
 */
export async function setPassword(
  db: Db,
  userId: string,
  input: { username: string; password: string },
): Promise<SetPasswordResult> {
  const username = Username.safeParse(input.username);
  if (!username.success) return { ok: false, error: "username" };
  const [user] = await db
    .select({ email: users.email, verified: users.emailVerified })
    .from(users)
    .where(eq(users.id, userId));
  if (!user) return { ok: false, error: "username" };
  const problem = checkPassword(input.password, { email: user.email, username: username.data });
  if (problem) return { ok: false, error: problem };
  if (await usernameTaken(db, username.data, userId)) return { ok: false, error: "username_taken" };
  const passwordHash = await hashPassword(input.password);
  const values = {
    username: username.data,
    passwordHash,
    emailConfirmed: user.verified !== null,
    updatedAt: new Date(),
  };
  try {
    await db
      .insert(passwordLogins)
      .values({ userId, ...values })
      .onConflictDoUpdate({ target: passwordLogins.userId, set: values });
  } catch (err) {
    if (/password_logins_username_key/.test(String(err)))
      return { ok: false, error: "username_taken" };
    throw err;
  }
  return { ok: true };
}

export async function removePassword(db: Db, userId: string): Promise<void> {
  await db.delete(passwordLogins).where(eq(passwordLogins.userId, userId));
}

/**
 * Called when someone proves they own the account's address (an email link, or Google,
 * LinkedIn or X). A password set before that proof is dropped, since whoever chose it may not
 * own the address; a confirmed one stays. Returns true when a password was dropped.
 */
export async function confirmEmailForPassword(db: Db, userId: string): Promise<boolean> {
  const dropped = await db
    .delete(passwordLogins)
    .where(and(eq(passwordLogins.userId, userId), eq(passwordLogins.emailConfirmed, false)))
    .returning({ userId: passwordLogins.userId });
  return dropped.length > 0;
}

const CONFIRM_DAYS = 7;

function confirmSignature(userId: string, email: string, expires: number, secret: string) {
  return createHmac("sha256", secret)
    .update(`confirm-email:${userId}:${email.toLowerCase()}:${expires}`)
    .digest("base64url");
}

/** A 7-day link that proves the address of a password account. */
export function confirmEmailUrl(
  siteUrl: string,
  user: { id: string; email: string },
  secret: string,
  now = new Date(),
): string {
  const expires = Math.floor(now.getTime() / 1000) + CONFIRM_DAYS * 86_400;
  const sig = confirmSignature(user.id, user.email, expires, secret);
  return `${siteUrl}/signup/confirm?u=${user.id}&e=${expires}&s=${sig}`;
}

/**
 * Follow a confirmation link: marks the address verified and the password as safe to keep.
 * The signature covers the address, so a link stops working if the address changes. With
 * apply false it only checks the link: the page asks for a click first, because mail scanners
 * open links on their own and must not confirm an account its owner never made.
 */
export async function confirmPasswordEmail(
  db: Db,
  q: { u?: string; e?: string; s?: string },
  secret: string,
  { now = new Date(), apply = true }: { now?: Date; apply?: boolean } = {},
): Promise<"confirmed" | "valid" | "expired" | "invalid"> {
  if (!q.u || !q.e || !q.s || !/^[0-9a-f-]{36}$/i.test(q.u)) return "invalid";
  const [user] = await db
    .select({ id: users.id, email: users.email })
    .from(users)
    .where(eq(users.id, q.u));
  if (!user) return "invalid";
  const expected = Buffer.from(confirmSignature(user.id, user.email, Number(q.e), secret));
  const given = Buffer.from(q.s);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return "invalid";
  if (Number(q.e) * 1000 < now.getTime()) return "expired";
  if (!apply) return "valid";
  await db
    .update(users)
    .set({ emailVerified: now })
    .where(and(eq(users.id, user.id), isNull(users.emailVerified)));
  await db
    .update(passwordLogins)
    .set({ emailConfirmed: true })
    .where(eq(passwordLogins.userId, user.id));
  return "confirmed";
}
