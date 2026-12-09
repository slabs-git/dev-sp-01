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

const Location = z.object({
  city: z.string().nullish(),
  region: z.string().nullish(),
  country: z.string().nullish(),
});
export const WorkableJob = z.object({
  title: z.string(),
  shortcode: z.string(),
  url: z.string(),
  shortlink: z.string().nullish(),
  application_url: z.string().nullish(),
  employment_type: z.string().nullish(),
  telecommuting: z.boolean().nullish(),
  workplace_type: z.string().nullish(),
  published_on: z.string().nullish(),
  created_at: z.string().nullish(),
  city: z.string().nullish(),
  state: z.string().nullish(),
  country: z.string().nullish(),
  locations: z.array(Location).nullish(),
  description: z.string().default(""),
});
export type WorkableJob = z.infer<typeof WorkableJob>;
const Account = z.object({ jobs: z.array(WorkableJob) });

const place = (l: z.infer<typeof Location>) =>
  [l.city, l.region, l.country].filter((x) => x?.trim()).join(", ");

function locationOf(job: WorkableJob): string | null {
  const all = job.locations?.length
    ? job.locations
    : [{ city: job.city, region: job.state, country: job.country }];
  const names = [...new Set(all.map(place).filter(Boolean))];
  return names.join("; ") || null;
}

/** Workable's public widget feed: every published job of an account, descriptions included. */
export const workable: SourceAdapter<WorkableJob> = {
  ats: "workable",
  async fetch(company, http) {
    const body = await http.getJson(
      `https://apply.workable.com/api/v1/widget/accounts/${encodeURIComponent(company.slug)}?details=true`,
    );
    return body === null ? null : Account.parse(body).jobs;
  },
  normalize(job) {
    const location = locationOf(job);
    const workplace = job.workplace_type ?? (job.telecommuting ? "remote" : null);
    const posted = job.published_on ?? job.created_at;
    return NormalizedJob.parse({
      externalId: job.shortcode,
      title: job.title.trim(),
      normalizedTitle: normalizeTitle(job.title),
      descriptionHtml: job.description,
      location,
      remoteType: detectRemoteType(workplace, location),
      salary: parseSalaryText(htmlToText(job.description)),
      seniority: detectSeniority(job.title),
      employmentType: detectEmploymentType(job.employment_type),
      applyUrl: job.url,
      postedAt: posted ? new Date(posted) : null,
    });
  },
};
