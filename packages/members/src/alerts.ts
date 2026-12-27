import { notify, type PushSender } from "./notifications.js";
import { createHmac, timingSafeEqual } from "node:crypto";
import { savedSearches, users, type Db } from "@samepath/db";
import { alertDigestEmail, type Mailer } from "@samepath/email";
import {
  formatSalary,
  parseSearchParams,
  searchJobs,
  slugify,
  toQueryString,
} from "@samepath/search";
import { and, eq, isNull, lte, or } from "drizzle-orm";
import { describeSearch } from "./saved-searches.js";

/**
 * Saved-search alert emails (build plan: "Email alerts for saved searches (daily or weekly)").
 * Each due search gets the jobs first seen since its last alert; searches with nothing new send
 * nothing but still move their window forward.
 */

/** How long since the last alert before a search is due. Slightly under the period, so a run a few minutes early still counts. */
const DUE_AFTER_MS = { daily: 20 * 3_600_000, weekly: 6.5 * 86_400_000 } as const;
const MAX_JOBS_PER_EMAIL = 10;

export type AlertRunFrequency = keyof typeof DUE_AFTER_MS;

export interface AlertRunOptions {
  mailer: Mailer;
  /** Public site URL for links, e.g. https://samepath.io (no trailing slash). */
  siteUrl: string;
  /** Secret for signing unsubscribe links. */
  secret: string;
  now?: Date;
  /** Also push the in-app notification, when web push is configured. */
  push?: PushSender | null;
}

export interface AlertRunResult {
  due: number;
  sent: number;
  /** Due searches with no new jobs. */
  empty: number;
  failed: number;
}

/** HMAC of the saved search id: the unsubscribe link works without signing in, but can't be forged. */
export function unsubscribeSignature(searchId: string, secret: string): string {
  return createHmac("sha256", secret)
    .update(`unsubscribe:${searchId}`)
    .digest("base64url")
    .slice(0, 32);
}

export function verifyUnsubscribe(searchId: string, signature: string, secret: string): boolean {
  const expected = Buffer.from(unsubscribeSignature(searchId, secret));
  const given = Buffer.from(signature);
  return expected.length === given.length && timingSafeEqual(expected, given);
}

export function unsubscribeUrl(siteUrl: string, searchId: string, secret: string): string {
  return `${siteUrl}/alerts/unsubscribe?id=${searchId}&sig=${unsubscribeSignature(searchId, secret)}`;
}

/** Turn off alerts for a saved search (the search itself stays saved). Returns whether it existed. */
export async function unsubscribeSearch(db: Db, searchId: string): Promise<boolean> {
  if (!/^[0-9a-f-]{36}$/i.test(searchId)) return false;
  const rows = await db
    .update(savedSearches)
    .set({ alertFrequency: "none" })
    .where(eq(savedSearches.id, searchId))
    .returning({ id: savedSearches.id });
  return rows.length > 0;
}

/** Send every due alert of one frequency. Safe to re-run: sent searches aren't due again until the next period. */
export async function runAlerts(
  db: Db,
  frequency: AlertRunFrequency,
  opts: AlertRunOptions,
): Promise<AlertRunResult> {
  const now = opts.now ?? new Date();
  const dueBefore = new Date(now.getTime() - DUE_AFTER_MS[frequency]);
  const due = await db
    .select({ search: savedSearches, email: users.email })
    .from(savedSearches)
    .innerJoin(users, eq(users.id, savedSearches.userId))
    .where(
      and(
        eq(savedSearches.alertFrequency, frequency),
        isNull(users.deletedAt),
        or(isNull(savedSearches.lastAlertedAt), lte(savedSearches.lastAlertedAt, dueBefore)),
      ),
    );

  const result: AlertRunResult = { due: due.length, sent: 0, empty: 0, failed: 0 };
  const isDue = or(
    isNull(savedSearches.lastAlertedAt),
    lte(savedSearches.lastAlertedAt, dueBefore),
  );
  for (const { search, email } of due) {
    // Claim the search before sending, so overlapping runs (a manual run during the scheduled
    // one, a queue retry) can't both email it. If the process dies mid-send, that period's alert
    // is skipped rather than sent twice.
    const [claimed] = await db
      .update(savedSearches)
      .set({ lastAlertedAt: now })
      .where(and(eq(savedSearches.id, search.id), isDue))
      .returning({ id: savedSearches.id });
    if (!claimed) continue;
    try {
      const params = parseSearchParams(search.queryJson as Record<string, string>);
      const since = search.lastAlertedAt ?? search.createdAt;
      const found = await searchJobs(
        db,
        { ...params, since, hiddenBy: search.userId, sort: "newest", page: undefined },
        now,
      );
      if (found.total > 0) {
        const query = toQueryString({ ...params, sort: "newest", page: undefined });
        const digest = alertDigestEmail({
          label: describeSearch(params),
          frequency,
          total: found.total,
          jobs: found.jobs.slice(0, MAX_JOBS_PER_EMAIL).map((j) => ({
            title: j.title,
            company: j.companyName,
            location: j.location,
            salary: formatSalary(j.salaryMin, j.salaryMax, j.salaryCurrency, j.salaryPeriod),
            url: `${opts.siteUrl}/jobs/${j.id}/${slugify(`${j.title} ${j.companyName}`)}`,
          })),
          searchUrl: `${opts.siteUrl}/jobs${query}`,
          manageUrl: `${opts.siteUrl}/saved?tab=searches`,
          unsubscribeUrl: unsubscribeUrl(opts.siteUrl, search.id, opts.secret),
        });
        await opts.mailer.send({
          to: email,
          ...digest,
          headers: {
            // RFC 8058 one-click unsubscribe: mail apps POST to this URL.
            "List-Unsubscribe": `<${opts.siteUrl}/api/alerts/unsubscribe?id=${search.id}&sig=${unsubscribeSignature(search.id, opts.secret)}>`,
            "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
          },
        });
        // The same news in the app (and as push), so people who live in the app see it too. The
        // email has gone, so a failure here is logged, not retried.
        const label = describeSearch(params);
        await notify(
          db,
          {
            userId: search.userId,
            type: "saved_search",
            title:
              found.total === 1
                ? `1 new job for ${label}`
                : `${String(found.total)} new jobs for ${label}`,
            body: found.jobs[0]
              ? `Including ${found.jobs[0].title} at ${found.jobs[0].companyName}`
              : null,
            url: `/jobs${query}`,
            dedupeKey: `saved_search:${search.id}:${now.toISOString().slice(0, 10)}`,
          },
          { push: opts.push ?? null },
        ).catch((err: unknown) => {
          console.error(`in-app notice for saved search ${search.id} failed:`, err);
        });
        result.sent++;
      } else {
        result.empty++;
      }
    } catch (err) {
      // Release the claim so the next run retries this search.
      await db
        .update(savedSearches)
        .set({ lastAlertedAt: search.lastAlertedAt })
        .where(and(eq(savedSearches.id, search.id), eq(savedSearches.lastAlertedAt, now)));
      result.failed++;
      console.error(`alert for saved search ${search.id} failed:`, err);
    }
  }
  return result;
}
