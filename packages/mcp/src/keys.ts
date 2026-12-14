import { createHash, randomBytes, randomUUID } from "node:crypto";
import { apiKeys, type Db } from "@samepath/db";
import { and, desc, eq, isNull } from "drizzle-orm";
import { PLANS, type Plan } from "./plans.js";

/** Keys look like sp_<43 url-safe characters>: easy to spot in a config file or a leak scan. */
export const KEY_PREFIX = "sp_";
const KEY_SHAPE = /^sp_[A-Za-z0-9_-]{43}$/;
/** How many keys one person may hold at once. */
export const MAX_KEYS_PER_USER = 10;

const hash = (token: string) => createHash("sha256").update(token).digest("hex");

/** The caller behind a request: who they are, what they bought, and their quota. */
export interface ApiCaller {
  keyId: string | null;
  userId: string | null;
  plan: Plan;
  monthlyQuota: number;
}

export const ANONYMOUS: ApiCaller = {
  keyId: null,
  userId: null,
  plan: "anonymous",
  monthlyQuota: 0,
};

export interface ApiKeySummary {
  id: string;
  name: string;
  prefix: string;
  plan: Exclude<Plan, "anonymous">;
  createdAt: Date;
  lastUsedAt: Date | null;
}

/**
 * Make a key. The secret is returned once and never stored: only its hash is kept.
 * New keys start on the free plan; a paid plan is set when someone buys one (setKeyPlan).
 */
export async function createApiKey(
  db: Db,
  userId: string,
  name: string,
): Promise<{ ok: true; id: string; token: string } | { ok: false; error: "too_many" }> {
  const existing = await listApiKeys(db, userId);
  if (existing.length >= MAX_KEYS_PER_USER) return { ok: false, error: "too_many" };
  const token = KEY_PREFIX + randomBytes(32).toString("base64url");
  const label = name.trim().replace(/\s+/g, " ").slice(0, 60) || "My key";
  const id = randomUUID();
  await db
    .insert(apiKeys)
    .values({ id, userId, name: label, prefix: token.slice(0, 10), keyHash: hash(token) });
  return { ok: true, id, token };
}

/** A person's live keys, newest first. */
export async function listApiKeys(db: Db, userId: string): Promise<ApiKeySummary[]> {
  return db
    .select({
      id: apiKeys.id,
      name: apiKeys.name,
      prefix: apiKeys.prefix,
      plan: apiKeys.plan,
      createdAt: apiKeys.createdAt,
      lastUsedAt: apiKeys.lastUsedAt,
    })
    .from(apiKeys)
    .where(and(eq(apiKeys.userId, userId), isNull(apiKeys.revokedAt)))
    .orderBy(desc(apiKeys.createdAt));
}

/** Revoke one of the person's own keys. True when a live key was revoked. */
export async function revokeApiKey(
  db: Db,
  userId: string,
  keyId: string,
  now = new Date(),
): Promise<boolean> {
  const rows = await db
    .update(apiKeys)
    .set({ revokedAt: now })
    .where(and(eq(apiKeys.id, keyId), eq(apiKeys.userId, userId), isNull(apiKeys.revokedAt)))
    .returning({ id: apiKeys.id });
  return rows.length > 0;
}

/** Put a key on a plan (billing webhook or admin). A custom quota overrides the plan's. */
export async function setKeyPlan(
  db: Db,
  keyId: string,
  plan: Exclude<Plan, "anonymous">,
  monthlyQuota: number | null = null,
): Promise<void> {
  await db.update(apiKeys).set({ plan, monthlyQuota }).where(eq(apiKeys.id, keyId));
}

/** Read the key from a bearer token. Null for anything that isn't a live key. */
export async function authenticate(
  db: Db,
  token: string,
  now = new Date(),
): Promise<ApiCaller | null> {
  if (!KEY_SHAPE.test(token)) return null;
  const [row] = await db
    .update(apiKeys)
    .set({ lastUsedAt: now })
    .where(and(eq(apiKeys.keyHash, hash(token)), isNull(apiKeys.revokedAt)))
    .returning({
      id: apiKeys.id,
      userId: apiKeys.userId,
      plan: apiKeys.plan,
      monthlyQuota: apiKeys.monthlyQuota,
    });
  if (!row) return null;
  return {
    keyId: row.id,
    userId: row.userId,
    plan: row.plan,
    monthlyQuota: row.monthlyQuota ?? PLANS[row.plan].monthlyQuota,
  };
}
