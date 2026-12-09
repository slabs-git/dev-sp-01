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
export const POSTED_OPTIONS = ["1", "7", "30"] as const;
export const SORT_OPTIONS = ["relevance", "newest", "salary"] as const;
export const PAGE_SIZE = 20;

const list = <T extends readonly [string, ...string[]]>(values: T) =>
  z
    .union([z.string(), z.array(z.string())])
    .optional()
    .transform((v) =>
      v === undefined ? [] : (Array.isArray(v) ? v : [v]).flatMap((x) => x.split(",")),
    )
    .transform((v) => [
      ...new Set(v.filter((x): x is T[number] => (values as readonly string[]).includes(x))),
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
  sort: z.enum(SORT_OPTIONS).optional().catch(undefined),
  page: z.coerce.number().int().min(1).max(500).optional().catch(undefined),
  /** Match the keyword in titles only (landing pages). Not read from URLs. */
  titleOnly: z.literal(true).optional().catch(undefined),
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
  for (const k of ["q", "l", "salary", "paid", "posted", "visa", "company", "sort", "page"]) {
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
  if (p.salary) out.set("salary", String(p.salary));
  if (p.paid) out.set("paid", "1");
  if (p.posted) out.set("posted", p.posted);
  if (p.visa) out.set("visa", "1");
  if (p.company) out.set("company", p.company);
  if (p.sort && p.sort !== "relevance") out.set("sort", p.sort);
  if (p.page && p.page > 1) out.set("page", String(p.page));
  const s = out.toString();
  return s ? `?${s}` : "";
}
