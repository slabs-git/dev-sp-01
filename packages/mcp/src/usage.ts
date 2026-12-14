import { apiUsage, type Db } from "@samepath/db";
import { and, eq, sql } from "drizzle-orm";
import type { ApiCaller } from "./keys.js";
import { ANONYMOUS_HOURLY } from "./plans.js";

/** First day of the UTC month, as the date column stores it. */
export const monthOf = (now: Date) =>
  `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, "0")}-01`;

export interface MeterResult {
  ok: boolean;
  used: number;
  limit: number;
  /** "month" for keys, "hour" for anonymous callers. */
  per: "month" | "hour";
}

/** Calls this month for a subject, in all and by tool. */
export async function usageFor(
  db: Db,
  subject: string,
  now = new Date(),
): Promise<{ total: number; byTool: Record<string, number> }> {
  const rows = await db
    .select({ tool: apiUsage.tool, calls: apiUsage.calls })
    .from(apiUsage)
    .where(and(eq(apiUsage.subject, subject), eq(apiUsage.month, monthOf(now))));
  const byTool = Object.fromEntries(rows.map((r) => [r.tool, r.calls]));
  return { total: rows.reduce((n, r) => n + r.calls, 0), byTool };
}

/**
 * Count one tool call and say whether it may go ahead. Keys are held to their monthly quota;
 * anonymous callers to an hourly allowance, counted in the same table under an hour bucket.
 * Every allowed call is recorded per tool, which is what usage-based billing reads.
 */
export async function meter(
  db: Db,
  caller: ApiCaller,
  ip: string,
  tool: string,
  now = new Date(),
): Promise<MeterResult> {
  const month = monthOf(now);
  const anonymous = caller.keyId === null;
  const subject = caller.keyId ?? `ip:${ip}:${now.toISOString().slice(0, 13)}`; // one bucket per IP and UTC hour
  const limit = anonymous ? ANONYMOUS_HOURLY : caller.monthlyQuota;
  const per = anonymous ? "hour" : "month";
  const [row] = await db
    .select({ n: sql<number>`coalesce(sum(${apiUsage.calls}), 0)::int` })
    .from(apiUsage)
    .where(and(eq(apiUsage.subject, subject), eq(apiUsage.month, month)));
  const used = row?.n ?? 0;
  if (used >= limit) return { ok: false, used, limit, per };
  await db
    .insert(apiUsage)
    .values({ subject, month, tool, calls: 1 })
    .onConflictDoUpdate({
      target: [apiUsage.subject, apiUsage.month, apiUsage.tool],
      set: { calls: sql`${apiUsage.calls} + 1` },
    });
  return { ok: true, used: used + 1, limit, per };
}

/** Drop anonymous hourly buckets older than a day; key usage is kept for billing. */
export async function pruneApiUsage(db: Db, now = new Date()): Promise<number> {
  const cutoff = new Date(now.getTime() - 86_400_000).toISOString().slice(0, 13);
  const rows = await db
    .delete(apiUsage)
    .where(sql`${apiUsage.subject} like 'ip:%' and right(${apiUsage.subject}, 13) < ${cutoff}`)
    .returning({ subject: apiUsage.subject });
  return rows.length;
}
