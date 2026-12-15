/**
 * Promoted slots on the home page carousel. Employers propose one for a live role with a short
 * headline and pitch; an admin approves it before it runs, and it's always labelled "Promoted".
 * Rotation is fair: the order changes every hour so no single promotion owns the first slide.
 */
import { companies, jobs, promotions, type Db } from "@samepath/db";
import { and, asc, desc, eq, gt, inArray, lte, sql } from "drizzle-orm";
import { z } from "zod";

const UUID = /^[0-9a-f-]{36}$/i;
const DAY = 86_400_000;
/** Pending or running promotions a company can have at once. */
export const MAX_ACTIVE_PROMOTIONS = 3;
export const PROMOTION_DAYS = [7, 14, 30] as const;

export const PromotionInput = z.object({
  jobId: z.string().regex(UUID, "Choose one of your live roles"),
  headline: z
    .string()
    .trim()
    .min(8, "Write a headline of at least 8 characters")
    .max(70, "Keep the headline under 70 characters"),
  pitch: z
    .string()
    .trim()
    .min(20, "Say a little more: at least 20 characters")
    .max(140, "Keep the pitch under 140 characters"),
  days: z.coerce
    .number()
    .refine((d) => (PROMOTION_DAYS as readonly number[]).includes(d), "Choose 7, 14 or 30 days"),
});
export type PromotionInput = z.input<typeof PromotionInput>;

export type PromotionResult =
  { ok: true; id: string } | { ok: false; field: string; message: string };

export async function createPromotion(
  db: Db,
  companyId: string,
  createdBy: string,
  input: PromotionInput,
  now = new Date(),
  /** "unpaid" when billing is on: it waits for checkout before it reaches review. */
  status: "pending" | "unpaid" = "pending",
): Promise<PromotionResult> {
  const parsed = PromotionInput.safeParse(input);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return {
      ok: false,
      field: String(issue?.path[0] ?? ""),
      message: issue?.message ?? "Check the form",
    };
  }
  const p = parsed.data;
  const [job] = await db
    .select({ id: jobs.id })
    .from(jobs)
    .where(
      and(
        eq(jobs.id, p.jobId),
        eq(jobs.companyId, companyId),
        sql`${jobs.closedAt} is null and ${jobs.hiddenAt} is null and (${jobs.reviewStatus} is null or ${jobs.reviewStatus} = 'approved')`,
      ),
    );
  if (!job) return { ok: false, field: "jobId", message: "Choose one of your live roles" };
  const [active] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(promotions)
    .where(
      and(
        eq(promotions.companyId, companyId),
        inArray(promotions.status, ["unpaid", "pending", "approved", "paused"]),
        gt(promotions.endsAt, now),
      ),
    );
  if ((active?.n ?? 0) >= MAX_ACTIVE_PROMOTIONS) {
    return {
      ok: false,
      field: "jobId",
      message: `You can run ${String(MAX_ACTIVE_PROMOTIONS)} promotions at once. Pause or wait for one to end.`,
    };
  }
  const [row] = await db
    .insert(promotions)
    .values({
      companyId,
      jobId: p.jobId,
      headline: p.headline,
      pitch: p.pitch,
      status,
      startsAt: now,
      endsAt: new Date(now.getTime() + p.days * DAY),
      createdBy,
    })
    .returning({ id: promotions.id });
  if (!row) throw new Error("promotion insert returned nothing");
  return { ok: true, id: row.id };
}

export type PromotionState =
  "awaiting_payment" | "in_review" | "running" | "paused" | "not_approved" | "ended" | "scheduled";

export interface CompanyPromotion {
  id: string;
  jobId: string;
  jobTitle: string;
  headline: string;
  pitch: string;
  state: PromotionState;
  reviewNote: string | null;
  startsAt: Date;
  endsAt: Date;
  impressions: number;
  clicks: number;
  /** Clicks per impression, 0–1; null before any impressions. */
  ctr: number | null;
}

const stateOf = (status: string, startsAt: Date, endsAt: Date, now: Date): PromotionState =>
  status === "unpaid"
    ? "awaiting_payment"
    : status === "pending"
      ? "in_review"
      : status === "rejected"
        ? "not_approved"
        : endsAt <= now
          ? "ended"
          : status === "paused"
            ? "paused"
            : startsAt > now
              ? "scheduled"
              : "running";

export async function companyPromotions(
  db: Db,
  companyId: string,
  now = new Date(),
): Promise<CompanyPromotion[]> {
  if (!UUID.test(companyId)) return [];
  const rows = await db
    .select({ p: promotions, jobTitle: jobs.title })
    .from(promotions)
    .innerJoin(jobs, eq(jobs.id, promotions.jobId))
    .where(eq(promotions.companyId, companyId))
    .orderBy(desc(promotions.createdAt));
  return rows.map(({ p, jobTitle }) => ({
    id: p.id,
    jobId: p.jobId,
    jobTitle,
    headline: p.headline,
    pitch: p.pitch,
    state: stateOf(p.status, p.startsAt, p.endsAt, now),
    reviewNote: p.reviewNote,
    startsAt: p.startsAt,
    endsAt: p.endsAt,
    impressions: p.impressions,
    clicks: p.clicks,
    ctr: p.impressions ? p.clicks / p.impressions : null,
  }));
}

/** Drop a promotion nobody paid for (the employer changed their mind at checkout). */
export async function cancelUnpaidPromotion(
  db: Db,
  companyId: string,
  id: string,
): Promise<boolean> {
  if (!UUID.test(id)) return false;
  const rows = await db
    .delete(promotions)
    .where(
      and(
        eq(promotions.id, id),
        eq(promotions.companyId, companyId),
        eq(promotions.status, "unpaid"),
      ),
    )
    .returning({ id: promotions.id });
  return rows.length > 0;
}

/** Pause or resume a running promotion. */
export async function setPromotionPaused(
  db: Db,
  companyId: string,
  id: string,
  paused: boolean,
): Promise<boolean> {
  if (!UUID.test(id)) return false;
  const rows = await db
    .update(promotions)
    .set({ status: paused ? "paused" : "approved" })
    .where(
      and(
        eq(promotions.id, id),
        eq(promotions.companyId, companyId),
        inArray(promotions.status, paused ? ["approved"] : ["paused"]),
      ),
    )
    .returning({ id: promotions.id });
  return rows.length > 0;
}

// --- Admin review -----------------------------------------------------------------------------

export async function pendingPromotions(db: Db) {
  return db
    .select({
      id: promotions.id,
      headline: promotions.headline,
      pitch: promotions.pitch,
      jobId: jobs.id,
      jobTitle: jobs.title,
      company: companies.name,
      createdAt: promotions.createdAt,
    })
    .from(promotions)
    .innerJoin(jobs, eq(jobs.id, promotions.jobId))
    .innerJoin(companies, eq(companies.id, promotions.companyId))
    .where(eq(promotions.status, "pending"))
    .orderBy(asc(promotions.createdAt));
}

/** Approve (it runs for its full length from now) or reject with a note the employer sees. */
export async function reviewPromotion(
  db: Db,
  id: string,
  decision: "approve" | "reject",
  note = "",
  now = new Date(),
): Promise<boolean> {
  if (!UUID.test(id)) return false;
  const [p] = await db
    .select()
    .from(promotions)
    .where(and(eq(promotions.id, id), eq(promotions.status, "pending")));
  if (!p) return false;
  const length = p.endsAt.getTime() - p.startsAt.getTime();
  await db
    .update(promotions)
    .set(
      decision === "approve"
        ? {
            status: "approved",
            startsAt: now,
            endsAt: new Date(now.getTime() + length),
            reviewNote: null,
          }
        : {
            status: "rejected",
            reviewNote: note.trim().slice(0, 300) || "It didn’t meet the promotion guidelines.",
          },
    )
    .where(eq(promotions.id, id));
  return true;
}

// --- The carousel -----------------------------------------------------------------------------

export interface LivePromotion {
  id: string;
  headline: string;
  pitch: string;
  company: string;
  companyDomain: string;
  verified: boolean;
  job: {
    id: string;
    title: string;
    location: string | null;
    remoteType: string;
    salaryMin: number | null;
    salaryMax: number | null;
    salaryCurrency: string | null;
    salaryPeriod: string | null;
  };
}

/** Running promotions for live roles, in an order that rotates every hour. */
export async function livePromotions(
  db: Db,
  { now = new Date(), limit = 6 } = {},
): Promise<LivePromotion[]> {
  const hour = Math.floor(now.getTime() / 3_600_000);
  const rows = await db
    .select({
      p: promotions,
      j: jobs,
      company: companies.name,
      domain: companies.domain,
      verifiedAt: companies.verifiedAt,
    })
    .from(promotions)
    .innerJoin(jobs, eq(jobs.id, promotions.jobId))
    .innerJoin(companies, eq(companies.id, promotions.companyId))
    .where(
      and(
        eq(promotions.status, "approved"),
        lte(promotions.startsAt, now),
        gt(promotions.endsAt, now),
        sql`${jobs.closedAt} is null and ${jobs.hiddenAt} is null`,
      ),
    )
    .orderBy(sql`md5(${promotions.id}::text || ${String(hour)})`)
    .limit(limit);
  return rows.map((r) => ({
    id: r.p.id,
    headline: r.p.headline,
    pitch: r.p.pitch,
    company: r.company,
    companyDomain: r.domain,
    verified: !!r.verifiedAt,
    job: {
      id: r.j.id,
      title: r.j.title,
      location: r.j.location,
      remoteType: r.j.remoteType,
      salaryMin: r.j.salaryMin,
      salaryMax: r.j.salaryMax,
      salaryCurrency: r.j.salaryCurrency,
      salaryPeriod: r.j.salaryPeriod,
    },
  }));
}

/** Count slides people actually saw (the page reports them once each). */
export async function recordPromotionImpressions(db: Db, ids: string[]): Promise<void> {
  const valid = [...new Set(ids.filter((id) => UUID.test(id)))].slice(0, 10);
  if (!valid.length) return;
  await db
    .update(promotions)
    .set({ impressions: sql`${promotions.impressions} + 1` })
    .where(and(inArray(promotions.id, valid), eq(promotions.status, "approved")));
}

/**
 * Return the role a promotion links to, counting the click when `count` is set and the promotion
 * is approved (clicks on pending, rejected or paused-at-review promotions don't count).
 */
export async function recordPromotionClick(
  db: Db,
  id: string,
  { count = true }: { count?: boolean } = {},
): Promise<string | null> {
  if (!UUID.test(id)) return null;
  if (count) {
    const [counted] = await db
      .update(promotions)
      .set({ clicks: sql`${promotions.clicks} + 1` })
      .where(and(eq(promotions.id, id), eq(promotions.status, "approved")))
      .returning({ jobId: promotions.jobId });
    if (counted) return counted.jobId;
  }
  const [row] = await db
    .select({ jobId: promotions.jobId })
    .from(promotions)
    .where(eq(promotions.id, id))
    .limit(1);
  return row?.jobId ?? null;
}
