import { rateLimits, type Db } from "@samepath/db";
import { lt, sql } from "drizzle-orm";

export interface LimitResult {
  ok: boolean;
  /** Requests used in the current window, including this one. */
  count: number;
  /** When the window resets. */
  resetAt: Date;
}

/**
 * Fixed-window rate limit kept in Postgres, so it holds across every web and worker instance
 * without Redis. One atomic upsert per check.
 */
export async function rateLimit(
  db: Db,
  key: string,
  max: number,
  windowSeconds: number,
  now = new Date(),
): Promise<LimitResult> {
  const windowMs = windowSeconds * 1000;
  const windowStart = new Date(Math.floor(now.getTime() / windowMs) * windowMs);
  const [row] = await db
    .insert(rateLimits)
    .values({ key: key.slice(0, 200), windowStart, count: 1 })
    .onConflictDoUpdate({
      target: [rateLimits.key, rateLimits.windowStart],
      set: { count: sql`${rateLimits.count} + 1` },
    })
    .returning({ count: rateLimits.count });
  const count = row?.count ?? 1;
  return { ok: count <= max, count, resetAt: new Date(windowStart.getTime() + windowMs) };
}

/** The limits the site uses, in one place so they're easy to review. */
export const LIMITS = {
  /** Magic links per email address per hour. */
  signInPerEmail: { max: 5, windowSeconds: 3600 },
  /** Magic links per IP per hour (stops one machine spraying many addresses). */
  signInPerIp: { max: 20, windowSeconds: 3600 },
  /** Password sign-in attempts per username or email per 15 minutes (slows guessing). */
  passwordPerLogin: { max: 10, windowSeconds: 900 },
  /** Password sign-in attempts per IP per hour. */
  passwordPerIp: { max: 60, windowSeconds: 3600 },
  /** Password accounts created per IP per hour. */
  signUpPerIp: { max: 10, windowSeconds: 3600 },
  /** Job reports per IP per hour. */
  reportPerIp: { max: 10, windowSeconds: 3600 },
  /** Direct job posts per company per day. */
  postPerCompany: { max: 20, windowSeconds: 86_400 },
  /** Saved searches created per user per hour. */
  saveSearchPerUser: { max: 30, windowSeconds: 3600 },
  /** Verification and vouch emails a user can trigger per day. */
  verifyPerUser: { max: 20, windowSeconds: 86_400 },
  /** Profile photo uploads per user per day. */
  photoPerUser: { max: 20, windowSeconds: 86_400 },
  /** Resumes read for profile import per user per day. */
  resumePerUser: { max: 20, windowSeconds: 86_400 },
  /** Candidate invites a company can send per day. */
  invitePerCompany: { max: 50, windowSeconds: 86_400 },
  /** Messages one person can send in conversations per hour. */
  messagePerUser: { max: 40, windowSeconds: 3600 },
  /** Teammate invitations a company can send per day. */
  teamInvitePerCompany: { max: 30, windowSeconds: 86_400 },
  /** Counted promotion clicks per IP per hour (more still redirect, they just don't count). */
  promoClickPerIp: { max: 30, windowSeconds: 3600 },
  /** Promotion impression reports per IP per hour (one per page view at most). */
  promoImpressionPerIp: { max: 120, windowSeconds: 3600 },
} as const;

/** Delete windows that ended more than a day ago. */
export async function pruneRateLimits(db: Db, now = new Date()): Promise<number> {
  const rows = await db
    .delete(rateLimits)
    .where(lt(rateLimits.windowStart, new Date(now.getTime() - 2 * 86_400_000)))
    .returning({ key: rateLimits.key });
  return rows.length;
}

/** The client IP from proxy headers (Render sets x-forwarded-for), else "unknown". */
export function clientIp(headers: { get(name: string): string | null }): string {
  const forwarded = headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return forwarded || headers.get("x-real-ip")?.trim() || "unknown";
}
