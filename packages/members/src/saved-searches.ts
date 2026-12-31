import { INDUSTRY_LABEL, JOB_CATEGORY_LABEL } from "@samepath/core";
import { savedSearches, type Db } from "@samepath/db";
import { parseSearchParams, toQueryString, type SearchParams } from "@samepath/search";
import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";

export const AlertFrequency = z.enum(["daily", "weekly", "none"]);
export type AlertFrequency = z.infer<typeof AlertFrequency>;

/** Users keep at most this many saved searches (keeps alert sending bounded). */
export const MAX_SAVED_SEARCHES = 20;

export interface SavedSearch {
  id: string;
  /** The search as a query string, e.g. "?q=data+engineer&remote=remote". */
  query: string;
  params: SearchParams;
  label: string;
  alertFrequency: AlertFrequency;
  lastAlertedAt: Date | null;
  createdAt: Date;
}

const ARRANGEMENT: Record<string, string> = {
  remote: "Remote",
  hybrid: "Hybrid",
  onsite: "On-site",
};

/** A short human label: "data engineer · Chicago · Remote · $150K+". */
export function describeSearch(p: SearchParams): string {
  const parts: string[] = [p.q || "All jobs"];
  if (p.category.length) parts.push(p.category.map((c) => JOB_CATEGORY_LABEL[c]).join(" or "));
  if (p.industry.length) parts.push(p.industry.map((i) => INDUSTRY_LABEL[i]).join(" or "));
  if (p.l) parts.push(p.l);
  if (p.remote.length) parts.push(p.remote.map((r) => ARRANGEMENT[r] ?? r).join(" or "));
  if (p.salary) parts.push(`$${Math.round(p.salary / 1000)}K+`);
  if (p.paid) parts.push("Pay listed");
  if (p.hourly) parts.push("Hourly");
  if (p.visa) parts.push("Sponsors visas");
  if (p.seniority.length) parts.push(p.seniority.join(", "));
  if (p.company) parts.push(p.company);
  return parts.join(" · ");
}

/** The search in URL form (no page or sort), so parseSearchParams reads it back exactly like a request. */
export function toQueryJson(p: SearchParams): Record<string, string> {
  const qs = toQueryString({ ...p, sort: undefined, page: undefined });
  return Object.fromEntries(new URLSearchParams(qs.slice(1)));
}

function fromRow(row: typeof savedSearches.$inferSelect): SavedSearch {
  const params = parseSearchParams(row.queryJson as Record<string, string>);
  return {
    id: row.id,
    query: toQueryString({ ...params, sort: undefined, page: undefined }),
    params,
    label: describeSearch(params),
    alertFrequency: AlertFrequency.parse(row.alertFrequency),
    lastAlertedAt: row.lastAlertedAt,
    createdAt: row.createdAt,
  };
}

export type SaveSearchResult =
  { ok: true; search: SavedSearch; created: boolean } | { ok: false; reason: "limit" };

/** Save a search. Saving the same search twice updates its alert frequency instead of duplicating it. */
export async function saveSearch(
  db: Db,
  userId: string,
  p: SearchParams,
  frequency: AlertFrequency,
  now = new Date(),
): Promise<SaveSearchResult> {
  const queryJson = toQueryJson(p);
  const key = JSON.stringify(queryJson);
  const existing = await db.select().from(savedSearches).where(eq(savedSearches.userId, userId));
  const same = existing.find((s) => JSON.stringify(s.queryJson) === key);
  if (same) {
    const [row] = await db
      .update(savedSearches)
      .set({ alertFrequency: frequency })
      .where(eq(savedSearches.id, same.id))
      .returning();
    return { ok: true, search: fromRow(row ?? same), created: false };
  }
  if (existing.length >= MAX_SAVED_SEARCHES) return { ok: false, reason: "limit" };
  // lastAlertedAt starts now, so the first alert only carries jobs that appear after saving.
  const [row] = await db
    .insert(savedSearches)
    .values({ userId, queryJson, alertFrequency: frequency, lastAlertedAt: now })
    .returning();
  if (!row) throw new Error("saved search insert returned nothing");
  return { ok: true, search: fromRow(row), created: true };
}

export async function listSavedSearches(db: Db, userId: string): Promise<SavedSearch[]> {
  const rows = await db
    .select()
    .from(savedSearches)
    .where(eq(savedSearches.userId, userId))
    .orderBy(desc(savedSearches.createdAt));
  return rows.map(fromRow);
}

export async function setAlertFrequency(
  db: Db,
  userId: string,
  id: string,
  frequency: AlertFrequency,
): Promise<void> {
  await db
    .update(savedSearches)
    .set({ alertFrequency: frequency })
    .where(and(eq(savedSearches.id, id), eq(savedSearches.userId, userId)));
}

export async function deleteSavedSearch(db: Db, userId: string, id: string): Promise<void> {
  await db
    .delete(savedSearches)
    .where(and(eq(savedSearches.id, id), eq(savedSearches.userId, userId)));
}

/**
 * The order to show saved searches in for "Most new this week": most jobs new this week first,
 * then most open jobs, then the saved order. Takes each search's counts, gives back indexes.
 */
export function byMostNew(counts: { total: number; fresh: number | null }[]): number[] {
  return counts
    .map((c, i) => ({ total: c.total, fresh: c.fresh ?? 0, i }))
    .sort((a, b) => b.fresh - a.fresh || b.total - a.total || a.i - b.i)
    .map((c) => c.i);
}
