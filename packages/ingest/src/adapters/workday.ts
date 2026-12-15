import {
  detectEmploymentType,
  detectRemoteType,
  detectSeniority,
  htmlToText,
  normalizeTitle,
  NormalizedJob,
  parseSalaryText,
} from "@samepath/core";
import { z } from "zod";
import type { SourceAdapter } from "../adapter.js";
import type { Http } from "../http.js";

const PAGE = 20; // Workday answers 400 to anything larger
/** Upper bound per company, so one giant employer can't stall a whole ingest run. */
export const WORKDAY_MAX_JOBS = 2000;

/**
 * A Workday board is identified by three parts, stored in the seed slug as
 * "tenant/wdN/site": e.g. "nvidia/wd5/NVIDIAExternalCareerSite" for
 * https://nvidia.wd5.myworkdayjobs.com/NVIDIAExternalCareerSite.
 */
export function parseWorkdaySlug(slug: string): { host: string; tenant: string; site: string } {
  const [tenant, pod, site, ...rest] = slug.split("/");
  if (!tenant || !pod || !site || rest.length || !/^wd\d+$/.test(pod)) {
    throw new Error(`workday slug must look like tenant/wd5/site, got "${slug}"`);
  }
  return { host: `${tenant}.${pod}.myworkdayjobs.com`, tenant, site };
}

const Posting = z.object({
  title: z.string(),
  externalPath: z.string(),
  locationsText: z.string().nullish(),
  postedOn: z.string().nullish(),
});
const SearchPage = z.object({
  total: z.number().nullish(),
  // Some boards list rows without a title or path (e.g. a "more jobs" stub); skip just those.
  jobPostings: z.array(z.unknown()).default([]),
});
const Info = z.object({
  title: z.string().nullish(),
  jobDescription: z.string().default(""),
  location: z.string().nullish(),
  additionalLocations: z.array(z.string()).nullish(),
  startDate: z.string().nullish(),
  timeType: z.string().nullish(),
  remoteType: z.string().nullish(),
  externalUrl: z.string().nullish(),
});
const Detail = z.object({ jobPostingInfo: Info });

/** One listed posting plus its detail record (null if that call failed), and its public URL. */
export const WorkdayJob = z.object({
  posting: Posting,
  info: Info.nullable(),
  url: z.string(),
});
export type WorkdayJob = z.infer<typeof WorkdayJob>;

async function search(api: string, http: Http): Promise<z.infer<typeof Posting>[] | null> {
  const all: z.infer<typeof Posting>[] = [];
  let total = Infinity;
  for (let offset = 0; offset < Math.min(total, WORKDAY_MAX_JOBS); offset += PAGE) {
    const body = await http.postJson(`${api}/jobs`, {
      appliedFacets: {},
      limit: PAGE,
      offset,
      searchText: "",
    });
    if (body === null) return offset === 0 ? null : all;
    const page = SearchPage.parse(body);
    // Workday reports the real total on the first page only (later pages may say 0).
    if (offset === 0) total = page.total ?? Infinity;
    for (const row of page.jobPostings) {
      const posting = Posting.safeParse(row);
      if (posting.success) all.push(posting.data);
    }
    if (page.jobPostings.length < PAGE) break;
  }
  return all;
}

/** Tenants word this freely ("Fully Remote", "Hybrid - 3 days", "On Site"). */
function workplaceOf(raw: string | null | undefined): string | null {
  if (!raw) return null;
  if (/remote/i.test(raw)) return "remote";
  if (/hybrid|flex/i.test(raw)) return "hybrid";
  if (/on.?site|office/i.test(raw)) return "onsite";
  return null;
}

/**
 * Workday's career-site API (the JSON the public myworkdayjobs.com pages read). Search results
 * carry no description, so each posting is read once more; a failed detail call keeps the job
 * with the search fields only.
 */
export const workday: SourceAdapter<WorkdayJob> = {
  ats: "workday",
  async count(company, http) {
    const { host, tenant, site } = parseWorkdaySlug(company.slug);
    const body = await http.postJson(`https://${host}/wday/cxs/${tenant}/${site}/jobs`, {
      appliedFacets: {},
      limit: PAGE,
      offset: 0,
      searchText: "",
    });
    if (body === null) return null;
    const page = SearchPage.parse(body);
    return page.total ?? page.jobPostings.length;
  },
  async fetch(company, http) {
    const { host, tenant, site } = parseWorkdaySlug(company.slug);
    const api = `https://${host}/wday/cxs/${tenant}/${site}`;
    const postings = await search(api, http);
    if (postings === null) return null;
    return Promise.all(
      postings.map(async (posting) => {
        let info: z.infer<typeof Info> | null = null;
        try {
          const body = await http.getJson(`${api}${posting.externalPath}`);
          if (body !== null) info = Detail.parse(body).jobPostingInfo;
        } catch {
          // keep the search fields
        }
        return { posting, info, url: `https://${host}/${site}${posting.externalPath}` };
      }),
    );
  },
  normalize({ posting, info, url }) {
    const html = info?.jobDescription ?? "";
    const places = info?.location
      ? [info.location, ...(info.additionalLocations ?? [])]
      : // "3 Locations" is a count, not a place.
        [posting.locationsText].filter((l) => l && !/^\d+ locations$/i.test(l));
    const location = [...new Set(places)].join("; ") || null;
    const title = (info?.title ?? posting.title).trim();
    return NormalizedJob.parse({
      externalId: posting.externalPath,
      title,
      normalizedTitle: normalizeTitle(title),
      descriptionHtml: html,
      location,
      remoteType: detectRemoteType(workplaceOf(info?.remoteType), location),
      salary: parseSalaryText(htmlToText(html)),
      seniority: detectSeniority(title),
      employmentType: detectEmploymentType(info?.timeType),
      applyUrl: info?.externalUrl ?? url,
      postedAt: info?.startDate ? new Date(info.startDate) : null,
    });
  },
};
