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

const API = "https://api.smartrecruiters.com/v1/companies";
const PAGE = 100; // the API's maximum
/** Upper bound per company, so one giant employer can't stall a whole ingest run. */
export const SMARTRECRUITERS_MAX_JOBS = 2000;

const Section = z.object({ title: z.string().nullish(), text: z.string().nullish() });
export const SmartRecruitersJob = z.object({
  id: z.string(),
  name: z.string(),
  releasedDate: z.string().nullish(),
  location: z
    .object({
      city: z.string().nullish(),
      region: z.string().nullish(),
      country: z.string().nullish(),
      fullLocation: z.string().nullish(),
      remote: z.boolean().nullish(),
      hybrid: z.boolean().nullish(),
    })
    .nullish(),
  typeOfEmployment: z.object({ label: z.string().nullish() }).nullish(),
  /** Only on the single-posting endpoint, which fetch() calls for every listed job. */
  jobAd: z
    .object({
      sections: z
        .object({
          companyDescription: Section.nullish(),
          jobDescription: Section.nullish(),
          qualifications: Section.nullish(),
          additionalInformation: Section.nullish(),
        })
        .nullish(),
    })
    .nullish(),
  postingUrl: z.string().nullish(),
  applyUrl: z.string().nullish(),
  /** Set by fetch(): the company identifier, to build the public URL when the feed lacks one. */
  companySlug: z.string().nullish(),
});
export type SmartRecruitersJob = z.infer<typeof SmartRecruitersJob>;
const ListPage = z.object({
  totalFound: z.number().default(0),
  content: z.array(SmartRecruitersJob).default([]),
});

async function listAll(slug: string, http: Http): Promise<SmartRecruitersJob[] | null> {
  const all: SmartRecruitersJob[] = [];
  for (let offset = 0; offset < SMARTRECRUITERS_MAX_JOBS; offset += PAGE) {
    const body = await http.getJson(
      `${API}/${encodeURIComponent(slug)}/postings?limit=${PAGE}&offset=${offset}`,
    );
    if (body === null) return offset === 0 ? null : all;
    const page = ListPage.parse(body);
    all.push(...page.content);
    if (page.content.length < PAGE || all.length >= page.totalFound) break;
  }
  return all;
}

function descriptionOf(job: SmartRecruitersJob): string {
  const s = job.jobAd?.sections;
  if (!s) return "";
  return [s.jobDescription, s.qualifications, s.additionalInformation, s.companyDescription]
    .flatMap((x) => (x?.text?.trim() ? [x.title ? `<h3>${x.title}</h3>${x.text}` : x.text] : []))
    .join("");
}

function locationOf(job: SmartRecruitersJob): string | null {
  const l = job.location;
  if (!l) return null;
  return (
    l.fullLocation?.trim() ||
    [l.city, l.region, l.country?.toUpperCase()].filter((x) => x?.trim()).join(", ") ||
    null
  );
}

/**
 * SmartRecruiters' public Posting API. The list endpoint has no descriptions, so each posting
 * is read once more; a posting whose detail call fails is kept with the list fields only.
 */
export const smartrecruiters: SourceAdapter<SmartRecruitersJob> = {
  ats: "smartrecruiters",
  async count(company, http) {
    const body = await http.getJson(
      `${API}/${encodeURIComponent(company.slug)}/postings?limit=1&offset=0`,
    );
    return body === null ? null : ListPage.parse(body).totalFound;
  },
  async fetch(company, http) {
    const listed = await listAll(company.slug, http);
    if (listed === null) return null;
    const base = `${API}/${encodeURIComponent(company.slug)}/postings`;
    return Promise.all(
      listed.map(async (item) => {
        let detail: SmartRecruitersJob | null = null;
        try {
          const body = await http.getJson(`${base}/${encodeURIComponent(item.id)}`);
          if (body !== null) detail = SmartRecruitersJob.parse(body);
        } catch {
          // keep the list item
        }
        return { ...item, ...detail, companySlug: company.slug };
      }),
    );
  },
  normalize(job, company) {
    const html = descriptionOf(job);
    const location = locationOf(job);
    const workplace = job.location?.remote ? "remote" : job.location?.hybrid ? "hybrid" : null;
    const slug = job.companySlug ?? company.slug;
    return NormalizedJob.parse({
      externalId: job.id,
      title: job.name.trim(),
      normalizedTitle: normalizeTitle(job.name),
      descriptionHtml: html,
      location,
      remoteType: detectRemoteType(workplace, location),
      salary: parseSalaryText(htmlToText(html)),
      seniority: detectSeniority(job.name),
      employmentType: detectEmploymentType(job.typeOfEmployment?.label),
      applyUrl:
        job.postingUrl ??
        job.applyUrl ??
        `https://jobs.smartrecruiters.com/${encodeURIComponent(slug)}/${encodeURIComponent(job.id)}`,
      postedAt: job.releasedDate ? new Date(job.releasedDate) : null,
    });
  },
};
