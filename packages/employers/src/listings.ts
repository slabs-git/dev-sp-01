import { randomUUID } from "node:crypto";
import {
  detectCategory,
  detectSeniority,
  detectVisaSponsorship,
  jobFingerprint,
  normalizeTitle,
} from "@samepath/core";
import { companies, events, jobs, sources, type Db } from "@samepath/db";
import { and, desc, eq, sql } from "drizzle-orm";
import { z } from "zod";

export type ListingStatus = "live" | "in_review" | "rejected" | "closed" | "removed";

export interface Listing {
  id: string;
  title: string;
  location: string | null;
  source: "imported" | "direct";
  status: ListingStatus;
  reviewNote: string | null;
  confirmed: boolean;
  views: number;
  applyClicks: number;
  saves: number;
  postedAt: Date | null;
  /** Whether the listing shows a pay range. */
  hasPay: boolean;
}

export interface CompanyStats {
  views: number;
  applyClicks: number;
  saves: number;
  liveListings: number;
}

const STATS_WINDOW_DAYS = 30;

function statusOf(j: {
  hiddenAt: Date | null;
  reviewStatus: string | null;
  closedAt: Date | null;
}): ListingStatus {
  if (j.hiddenAt) return "removed";
  if (j.reviewStatus === "pending") return "in_review";
  if (j.reviewStatus === "rejected") return "rejected";
  if (j.closedAt) return "closed";
  return "live";
}

/** Every listing for a company, live first, with its last-30-day views, apply clicks and saves. */
export async function companyListings(
  db: Db,
  companyId: string,
  now = new Date(),
): Promise<Listing[]> {
  const since = new Date(now.getTime() - STATS_WINDOW_DAYS * 86_400_000).toISOString();
  const count = (type: string) =>
    sql<number>`(select count(*)::int from ${events} e where e.job_id = ${jobs.id} and e.type = ${type} and e.at >= ${since}::timestamptz)`;
  const rows = await db
    .select({
      id: jobs.id,
      title: jobs.title,
      location: jobs.location,
      sourceKind: sources.kind,
      hiddenAt: jobs.hiddenAt,
      reviewStatus: jobs.reviewStatus,
      reviewNote: jobs.reviewNote,
      closedAt: jobs.closedAt,
      confirmedAt: jobs.employerConfirmedAt,
      postedAt: jobs.postedAt,
      salaryMin: jobs.salaryMin,
      views: count("view"),
      applyClicks: count("apply_click"),
      saves: count("save"),
    })
    .from(jobs)
    .innerJoin(sources, eq(sources.id, jobs.sourceId))
    .where(eq(jobs.companyId, companyId))
    .orderBy(
      desc(sql`${jobs.closedAt} is null and ${jobs.hiddenAt} is null`),
      desc(jobs.firstSeenAt),
    );
  const order: ListingStatus[] = ["in_review", "live", "rejected", "closed", "removed"];
  return rows
    .map((r) => ({
      id: r.id,
      title: r.title,
      location: r.location,
      source: r.sourceKind === "direct" ? ("direct" as const) : ("imported" as const),
      status: statusOf(r),
      reviewNote: r.reviewNote,
      confirmed: !!r.confirmedAt,
      views: r.views,
      applyClicks: r.applyClicks,
      saves: r.saves,
      postedAt: r.postedAt,
      hasPay: r.salaryMin !== null,
    }))
    .sort((a, b) => order.indexOf(a.status) - order.indexOf(b.status));
}

export function summarize(listings: Listing[]): CompanyStats {
  return listings.reduce(
    (s, l) => ({
      views: s.views + l.views,
      applyClicks: s.applyClicks + l.applyClicks,
      saves: s.saves + l.saves,
      liveListings: s.liveListings + (l.status === "live" ? 1 : 0),
    }),
    { views: 0, applyClicks: 0, saves: 0, liveListings: 0 },
  );
}

const ownJob = (companyId: string, jobId: string) =>
  and(eq(jobs.id, jobId), eq(jobs.companyId, companyId));
const UUID = /^[0-9a-f-]{36}$/i;

/** The employer vouches that an imported listing is theirs and current. */
export async function confirmListing(db: Db, companyId: string, jobId: string): Promise<boolean> {
  if (!UUID.test(jobId)) return false;
  const rows = await db
    .update(jobs)
    .set({ employerConfirmedAt: new Date() })
    .where(ownJob(companyId, jobId))
    .returning({ id: jobs.id });
  return rows.length > 0;
}

/** Take a listing off samepath at once. Unlike closing, ingestion never brings it back. */
export async function removeListing(
  db: Db,
  companyId: string,
  jobId: string,
  reason: string,
): Promise<boolean> {
  if (!UUID.test(jobId)) return false;
  const rows = await db
    .update(jobs)
    .set({ hiddenAt: new Date(), hiddenReason: `employer: ${reason.slice(0, 200)}` })
    .where(ownJob(companyId, jobId))
    .returning({ id: jobs.id });
  return rows.length > 0;
}

const money = z
  .union([z.number(), z.string()])
  .transform((v) => (typeof v === "number" ? v : Number(v.replace(/[^0-9.]/g, ""))))
  .pipe(
    z
      .number({ error: "Enter a number" })
      .positive("Enter the salary range: both ends are required"),
  );

export const PostInput = z
  .object({
    title: z.string().trim().min(3, "Add a job title").max(120),
    location: z.string().trim().min(2, "Add a location, or Remote").max(120),
    remoteType: z.enum(["remote", "hybrid", "onsite"]),
    employmentType: z.enum(["full_time", "part_time", "contract", "internship", "temporary"]),
    salaryMin: money,
    salaryMax: money,
    salaryPeriod: z.enum(["year", "hour"]),
    description: z
      .string()
      .trim()
      .min(200, "Describe the role in at least 200 characters")
      .max(20_000),
    /** "samepath": people apply here and land in the pipeline. "link": your own page. */
    applyMethod: z.enum(["samepath", "link"]).default("link"),
    applyUrl: z
      .string()
      .trim()
      .optional()
      .transform((u) => u || undefined),
  })
  .superRefine((p, ctx) => {
    if (p.applyMethod === "samepath") return;
    if (!p.applyUrl || !/^https:\/\/[^\s/$.?#].[^\s]*$/i.test(p.applyUrl))
      ctx.addIssue({
        code: "custom",
        path: ["applyUrl"],
        message: p.applyUrl?.startsWith("http://")
          ? "The apply link must start with https://"
          : "Enter the full link where people apply, starting with https://",
      });
  })
  .refine((p) => p.salaryMax >= p.salaryMin, {
    error: "The maximum salary can't be below the minimum",
    path: ["salaryMax"],
  })
  .refine((p) => (p.salaryPeriod === "year" ? p.salaryMin >= 10_000 : p.salaryMin >= 7), {
    error: "That salary looks too low for the period. Check year vs hour.",
    path: ["salaryMin"],
  })
  .refine((p) => p.salaryMax <= p.salaryMin * 3, {
    error: "Keep the range realistic: the maximum can be at most 3× the minimum",
    path: ["salaryMax"],
  });
export type PostInput = z.input<typeof PostInput>;

const escapeHtml = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** Plain text with blank-line paragraphs and "- " bullets, to safe HTML. */
export function descriptionToHtml(text: string): string {
  return text
    .split(/\n\s*\n/)
    .map((block) => {
      const lines = block
        .split("\n")
        .map((l) => l.trim())
        .filter(Boolean);
      if (lines.length && lines.every((l) => /^[-*•]\s+/.test(l))) {
        return `<ul>${lines.map((l) => `<li>${escapeHtml(l.replace(/^[-*•]\s+/, ""))}</li>`).join("")}</ul>`;
      }
      return `<p>${lines.map(escapeHtml).join("<br>")}</p>`;
    })
    .join("");
}

/** A direct post goes to the review queue; it's listed once an admin approves it (M9). */
export async function postJob(db: Db, companyId: string, input: PostInput): Promise<string> {
  const p = PostInput.parse(input);
  const [company] = await db.select().from(companies).where(eq(companies.id, companyId));
  if (!company) throw new Error("unknown company");
  const sourceName = `direct:${company.domain}`;
  await db
    .insert(sources)
    .values({ kind: "direct", name: sourceName, companyId })
    .onConflictDoNothing();
  const [source] = await db
    .select({ id: sources.id })
    .from(sources)
    .where(eq(sources.name, sourceName));
  if (!source) throw new Error("direct source missing");
  const html = descriptionToHtml(p.description);
  const id = randomUUID();
  const onSamepath = p.applyMethod === "samepath";
  const [row] = await db
    .insert(jobs)
    .values({
      id,
      companyId,
      sourceId: source.id,
      externalId: randomUUID(),
      title: p.title,
      normalizedTitle: normalizeTitle(p.title),
      descriptionHtml: html,
      descriptionText: p.description,
      location: p.location,
      remoteType: p.remoteType,
      salaryMin: Math.round(p.salaryMin),
      salaryMax: Math.round(p.salaryMax),
      salaryCurrency: "USD",
      salaryPeriod: p.salaryPeriod,
      seniority: detectSeniority(p.title),
      employmentType: p.employmentType,
      visaSponsorship: detectVisaSponsorship(p.description),
      category: detectCategory(p.title),
      // Applications on samepath go through the job's own apply page.
      applyUrl: onSamepath ? `/jobs/${id}/application` : (p.applyUrl ?? ""),
      applyOnSamepath: onSamepath,
      postedAt: null,
      fingerprint: jobFingerprint(company.domain, p.title, p.location),
      reviewStatus: "pending",
      employerConfirmedAt: new Date(),
    })
    .returning({ id: jobs.id });
  if (!row) throw new Error("job insert returned nothing");
  return row.id;
}

/** Record a job view or apply click (saves are recorded when saving). */
export async function recordJobEvent(
  db: Db,
  jobId: string,
  type: "view" | "apply_click",
  userId?: string | null,
): Promise<void> {
  if (!UUID.test(jobId)) return;
  await db.insert(events).values({ jobId, type, userId: userId ?? null });
}
