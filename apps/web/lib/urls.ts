import { slugify } from "@samepath/search";

export const jobPath = (job: { id: string; title: string; companyName: string }) =>
  `/jobs/${job.id}/${slugify(`${job.title} ${job.companyName}`)}`;

export const companyPath = (domain: string) => `/companies/${encodeURIComponent(domain)}`;

export const siteUrl = () =>
  (process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000").replace(/\/$/, "");
