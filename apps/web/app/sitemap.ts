import type { MetadataRoute } from "next";
import { indexableHandles } from "@samepath/members";
import { jobsForSitemap, listCompanies } from "@samepath/search";
import { db } from "@/lib/db";
import { indexableLandingPages } from "@/lib/landing";
import { companyPath, jobPath, siteUrl } from "@/lib/urls";

export const dynamic = "force-dynamic";

/** Every open job, company with open jobs, landing page with enough jobs, and card its owner opted in. */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const base = siteUrl();
  const [jobs, companies, landing, cards] = await Promise.all([
    jobsForSitemap(db()),
    listCompanies(db(), 5000),
    indexableLandingPages(),
    indexableHandles(db()),
  ]);
  const now = new Date();
  return [
    { url: `${base}/`, lastModified: now, changeFrequency: "daily", priority: 1 },
    { url: `${base}/jobs`, lastModified: now, changeFrequency: "hourly", priority: 0.9 },
    { url: `${base}/browse`, lastModified: now, changeFrequency: "daily", priority: 0.8 },
    { url: `${base}/companies`, lastModified: now, changeFrequency: "daily", priority: 0.6 },
    { url: `${base}/employers`, changeFrequency: "monthly", priority: 0.4 },
    { url: `${base}/privacy`, changeFrequency: "yearly", priority: 0.1 },
    { url: `${base}/terms`, changeFrequency: "yearly", priority: 0.1 },
    ...landing.map((p) => ({
      url: `${base}/browse/${p.slug}`,
      lastModified: now,
      changeFrequency: "daily" as const,
      priority: 0.8,
    })),
    ...companies.map((c) => ({
      url: `${base}${companyPath(c.domain)}`,
      lastModified: now,
      changeFrequency: "daily" as const,
      priority: 0.5,
    })),
    ...cards.map((c) => ({
      url: `${base}/p/${c.handle}`,
      lastModified: c.updatedAt,
      changeFrequency: "weekly" as const,
      priority: 0.3,
    })),
    ...jobs.map((j) => ({
      url: `${base}${jobPath(j)}`,
      lastModified: new Date(j.lastSeenAt),
      changeFrequency: "daily" as const,
      priority: 0.7,
    })),
  ];
}
