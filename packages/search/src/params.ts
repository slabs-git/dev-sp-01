import { Industry, JobCategory } from "@samepath/core";
import { z } from "zod";

export const REMOTE_OPTIONS = ["remote", "hybrid", "onsite"] as const;
export const SENIORITY_OPTIONS = [
  "intern",
  "entry",
  "mid",
  "senior",
  "staff",
  "principal",
  "manager",
  "director",
  "executive",
] as const;
export const CATEGORY_OPTIONS = JobCategory.options;
export const INDUSTRY_OPTIONS = Industry.options;
export const POSTED_OPTIONS = ["1", "7", "30"] as const;
export const SORT_OPTIONS = ["relevance", "newest", "salary"] as const;
export const PAGE_SIZE = 20;
export const MAX_SKILLS = 10;

const list = <T extends string>(values: readonly T[]) =>
  z
    .union([z.string(), z.array(z.string())])
    .optional()
    .transform((v) =>
      v === undefined ? [] : (Array.isArray(v) ? v : [v]).flatMap((x) => x.split(",")),
    )
    .transform((v) => [
      ...new Set(v.filter((x): x is T => (values as readonly string[]).includes(x))),
    ]);

const text = (max: number) =>
  z
    .string()
    .optional()
    .transform((v) => v?.trim().replace(/\s+/g, " ").slice(0, max) ?? "");

/** Search state lives in the URL. Unknown or invalid values are dropped, never errors. */
export const SearchParams = z.object({
  q: text(120),
  l: text(80),
  remote: list(REMOTE_OPTIONS),
  seniority: list(SENIORITY_OPTIONS),
  /** Kinds of work (job categories), any of. */
  category: list(CATEGORY_OPTIONS),
  /** Company industries, any of. */
  industry: list(INDUSTRY_OPTIONS),
  /** Only jobs paid by the hour. */
  hourly: z
    .string()
    .optional()
    .transform((v) => v === "1" || v === "true" || v === "on"),
  /** Annual USD salary floor: jobs whose range reaches at least this. */
  salary: z.coerce.number().int().min(0).max(1_000_000).optional().catch(undefined),
  /** Only jobs that list pay. */
  paid: z
    .string()
    .optional()
    .transform((v) => v === "1" || v === "true" || v === "on"),
  posted: z.enum(POSTED_OPTIONS).optional().catch(undefined),
  /** Only jobs whose listing says it sponsors work visas. */
  visa: z
    .string()
    .optional()
    .transform((v) => v === "1" || v === "true" || v === "on"),
  company: text(120),
  /** Leave out jobs the signed-in person already tracks (see trackedBy). */
  untracked: z
    .string()
    .optional()
    .transform((v) => v === "1" || v === "true" || v === "on"),
  sort: z.enum(SORT_OPTIONS).optional().catch(undefined),
  /**
   * Skills from a plain-language search. Jobs that mention more of them rank higher; with no
   * keyword, a job must mention at least one. Optional so code that builds params can leave it out.
   */
  skills: z
    .union([z.string(), z.array(z.string())])
    .optional()
    .transform((v) => {
      const all = (v === undefined ? [] : Array.isArray(v) ? v : [v])
        .flatMap((x) => x.split(","))
        .map((x) => x.trim().toLowerCase().replace(/\s+/g, " ").slice(0, 40))
        .filter(Boolean);
      const out = [...new Set(all)].slice(0, MAX_SKILLS);
      return out.length ? out : undefined;
    })
    .optional(),
  /** Search the keyword as typed: don't read it as a plain-language request. */
  exact: z
    .string()
    .optional()
    .transform((v) => (v === "1" || v === "true" ? true : undefined))
    .optional(),
  page: z.coerce.number().int().min(1).max(500).optional().catch(undefined),
  /** Match the keyword in titles only (landing pages). Not read from URLs. */
  titleOnly: z.literal(true).optional().catch(undefined),
  /** Whose tracked jobs `untracked` leaves out: the signed-in user. Not read from URLs. */
  trackedBy: z.uuid().optional().catch(undefined),
  /** Leave out companies this signed-in person hid from their searches. Not read from URLs. */
  hiddenBy: z.uuid().optional().catch(undefined),
  /** Only jobs first seen after this moment (alert emails). Not read from URLs. */
  since: z.date().optional().catch(undefined),
});
export type SearchParams = z.output<typeof SearchParams>;

/** Parse a Next.js `searchParams` object or a URLSearchParams. */
export function parseSearchParams(
  input: URLSearchParams | Record<string, string | string[] | undefined>,
): SearchParams {
  const obj: Record<string, string | string[]> = {};
  const entries = input instanceof URLSearchParams ? [...input.entries()] : Object.entries(input);
  for (const [k, v] of entries) {
    if (v === undefined) continue;
    const prev = obj[k];
    obj[k] =
      prev === undefined
        ? v
        : [...(Array.isArray(prev) ? prev : [prev]), ...(Array.isArray(v) ? v : [v])];
  }
  // A malformed single value for a scalar field falls back to its default via .catch().
  delete obj.titleOnly;
  delete obj.since;
  delete obj.trackedBy;
  delete obj.hiddenBy;
  for (const k of [
    "q",
    "l",
    "salary",
    "paid",
    "posted",
    "visa",
    "hourly",
    "untracked",
    "company",
    "sort",
    "page",
    "exact",
  ]) {
    const v = obj[k];
    if (Array.isArray(v)) obj[k] = v[0] ?? "";
  }
  return SearchParams.parse(obj);
}

/** Serialize back to a query string, omitting defaults, so URLs stay short and canonical. */
export function toQueryString(p: Partial<SearchParams>): string {
  const out = new URLSearchParams();
  if (p.q) out.set("q", p.q);
  if (p.l) out.set("l", p.l);
  if (p.remote?.length) out.set("remote", p.remote.join(","));
  if (p.seniority?.length) out.set("seniority", p.seniority.join(","));
  if (p.category?.length) out.set("category", p.category.join(","));
  if (p.industry?.length) out.set("industry", p.industry.join(","));
  if (p.hourly) out.set("hourly", "1");
  if (p.salary) out.set("salary", String(p.salary));
  if (p.paid) out.set("paid", "1");
  if (p.posted) out.set("posted", p.posted);
  if (p.visa) out.set("visa", "1");
  if (p.company) out.set("company", p.company);
  if (p.untracked) out.set("untracked", "1");
  if (p.skills?.length) out.set("skills", p.skills.join(","));
  if (p.exact) out.set("exact", "1");
  if (p.sort && p.sort !== "relevance") out.set("sort", p.sort);
  if (p.page && p.page > 1) out.set("page", String(p.page));
  const s = out.toString();
  return s ? `?${s}` : "";
}
