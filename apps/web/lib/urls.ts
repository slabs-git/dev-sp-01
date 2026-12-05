import { slugify } from "@samepath/search";

export const jobPath = (job: { id: string; title: string; companyName: string }) =>
  `/jobs/${job.id}/${slugify(`${job.title} ${job.companyName}`)}`;

export const companyPath = (domain: string) => `/companies/${encodeURIComponent(domain)}`;

/**
 * The site's public origin for canonical links, sitemaps and emails. NEXT_PUBLIC_SITE_URL wins;
 * on Vercel without it, the project's production domain; localhost in development.
 */
export const siteUrl = () => {
  const vercelHost = process.env.VERCEL_PROJECT_PRODUCTION_URL;
  const url =
    process.env.NEXT_PUBLIC_SITE_URL ??
    (vercelHost ? `https://${vercelHost}` : "http://localhost:3000");
  return url.replace(/\/$/, "");
};
