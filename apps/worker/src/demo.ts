/**
 * Deterministic demo data for end-to-end tests and offline development: fictional companies on
 * reserved `.example` domains. Never loaded in production (the CLI refuses unless asked twice).
 */
import {
  detectCategory,
  detectVisaSponsorship,
  htmlToText,
  jobFingerprint,
  normalizeTitle,
} from "@samepath/core";
import { companies, events, jobs, promotions, sources, type Db } from "@samepath/db";
import { sql } from "drizzle-orm";

const COMPANIES = [
  { name: "Fernwood Labs", domain: "fernwood.example", ats: "greenhouse" as const },
  { name: "Ochre Analytics", domain: "ochre.example", ats: "lever" as const },
  { name: "Terracotta Health", domain: "terracotta.example", ats: "ashby" as const },
  { name: "Sage Payments", domain: "sage.example", ats: "greenhouse" as const },
];

type Seed = {
  title: string;
  company: number;
  location: string;
  remote: "remote" | "hybrid" | "onsite";
  seniority: "entry" | "mid" | "senior" | "staff" | "manager";
  salary?: [number, number, "year" | "hour"];
  days: number;
  skills: string;
};

const JOBS: Seed[] = [
  {
    title: "Senior Backend Engineer",
    company: 0,
    location: "New York, NY",
    remote: "hybrid",
    seniority: "senior",
    salary: [180000, 220000, "year"],
    days: 1,
    skills: "Go, PostgreSQL and Kafka",
  },
  {
    title: "Frontend Engineer",
    company: 0,
    location: "Remote (US)",
    remote: "remote",
    seniority: "mid",
    salary: [140000, 170000, "year"],
    days: 2,
    skills: "React, TypeScript and accessibility",
  },
  {
    title: "Staff Platform Engineer",
    company: 0,
    location: "Remote (US)",
    remote: "remote",
    seniority: "staff",
    salary: [230000, 280000, "year"],
    days: 4,
    skills: "Kubernetes, Terraform and AWS",
  },
  {
    title: "Engineering Manager, Payments",
    company: 3,
    location: "San Francisco, CA",
    remote: "hybrid",
    seniority: "manager",
    salary: [240000, 290000, "year"],
    days: 3,
    skills: "payments systems and team leadership",
  },
  {
    title: "Data Analyst",
    company: 1,
    location: "Austin, TX",
    remote: "onsite",
    seniority: "entry",
    salary: [40, 55, "hour"],
    days: 5,
    skills: "SQL, Tableau and dbt",
  },
  {
    title: "Senior Data Engineer",
    company: 1,
    location: "Chicago, IL",
    remote: "hybrid",
    seniority: "senior",
    salary: [165000, 195000, "year"],
    days: 6,
    skills: "Python, Spark and Airflow",
  },
  {
    title: "Machine Learning Engineer",
    company: 1,
    location: "Remote (US)",
    remote: "remote",
    seniority: "mid",
    days: 8,
    skills: "PyTorch, Python and model serving",
  },
  {
    title: "Product Designer",
    company: 2,
    location: "Boston, MA",
    remote: "hybrid",
    seniority: "mid",
    salary: [120000, 150000, "year"],
    days: 2,
    skills: "Figma, research and design systems",
  },
  {
    title: "Senior Product Manager",
    company: 2,
    location: "Remote (US)",
    remote: "remote",
    seniority: "senior",
    salary: [170000, 210000, "year"],
    days: 9,
    skills: "roadmaps, discovery and healthcare workflows",
  },
  {
    title: "iOS Engineer",
    company: 2,
    location: "Boston, MA",
    remote: "onsite",
    seniority: "mid",
    days: 12,
    skills: "Swift, SwiftUI and HealthKit",
  },
  {
    title: "Site Reliability Engineer",
    company: 3,
    location: "Denver, CO",
    remote: "hybrid",
    seniority: "senior",
    salary: [175000, 205000, "year"],
    days: 15,
    skills: "observability, incident response and Go",
  },
  {
    title: "Junior Software Engineer",
    company: 3,
    location: "Remote (US)",
    remote: "remote",
    seniority: "entry",
    salary: [95000, 115000, "year"],
    days: 20,
    skills: "Java, Spring and testing",
  },
  {
    title: "Security Engineer",
    company: 0,
    location: "New York, NY",
    remote: "onsite",
    seniority: "senior",
    salary: [190000, 230000, "year"],
    days: 25,
    skills: "threat modeling, AppSec and cloud security",
  },
  {
    title: "Customer Support Specialist",
    company: 3,
    location: "Remote (US)",
    remote: "remote",
    seniority: "entry",
    salary: [24, 30, "hour"],
    days: 30,
    skills: "Zendesk and clear writing",
  },
];

/** Reset the demo companies and insert the demo jobs. Idempotent. */
export async function loadDemoData(db: Db, now = new Date()): Promise<number> {
  const domains = COMPANIES.map((c) => c.domain);
  await db.execute(
    sql`delete from jobs where company_id in (select id from companies where domain in ${domains})`,
  );
  await db.execute(
    sql`delete from sources where company_id in (select id from companies where domain in ${domains})`,
  );
  await db.execute(sql`delete from companies where domain in ${domains}`);

  const companyRows = await db
    .insert(companies)
    .values(
      COMPANIES.map((c, i) => ({
        name: c.name,
        domain: c.domain,
        atsType: c.ats,
        atsSlug: c.domain.split(".")[0],
        verifiedAt: i === 0 ? now : null,
      })),
    )
    .returning();
  const sourceRows = await db
    .insert(sources)
    .values(
      companyRows.map((c) => ({
        kind: "ats" as const,
        name: `${c.atsType ?? "ats"}:${c.atsSlug ?? c.domain}`,
        companyId: c.id,
      })),
    )
    .returning();

  const rows = JOBS.map((j, i) => {
    const company = companyRows[j.company];
    const source = sourceRows[j.company];
    if (!company || !source) throw new Error(`demo job ${j.title} has no company`);
    // One description carries markup a feed might send, so tests can check it's sanitized.
    const evil =
      i === 0
        ? `<script>window.__pwned = true</script><p onclick="alert(1)">You’ll have a real say in the roadmap from your first week.</p>`
        : "";
    // A mix of visa wording, so the sponsorship badge and filter have something to show.
    const visa = [
      "",
      "<p>Visa sponsorship is available for this role.</p>",
      "<p>Candidates must be authorized to work without visa sponsorship.</p>",
    ][i % 3];
    const html = `<p>${company.name} is hiring a ${j.title} to work on ${j.skills}.</p><h2>What you'll do</h2><ul><li>Ship work that matters to real users</li><li>Pair with a small, senior team</li></ul>${visa}${evil}`;
    return {
      companyId: company.id,
      sourceId: source.id,
      externalId: `demo-${i + 1}`,
      title: j.title,
      normalizedTitle: normalizeTitle(j.title),
      descriptionHtml: html,
      descriptionText: htmlToText(html),
      visaSponsorship: detectVisaSponsorship(htmlToText(html)),
      category: detectCategory(j.title),
      location: j.location,
      remoteType: j.remote,
      seniority: j.seniority,
      employmentType: "full_time" as const,
      salaryMin: j.salary?.[0] ?? null,
      salaryMax: j.salary?.[1] ?? null,
      salaryCurrency: j.salary ? "USD" : null,
      salaryPeriod: j.salary?.[2] ?? null,
      applyUrl: `https://${company.domain}/careers/demo-${i + 1}`,
      postedAt: new Date(now.getTime() - j.days * 86_400_000),
      firstSeenAt: now,
      lastSeenAt: now,
      fingerprint: jobFingerprint(company.domain, j.title, j.location),
    };
  });
  // A closed role, to check closed pages render a notice and stay out of search.
  const [first] = rows;
  if (!first) throw new Error("no demo jobs");
  const closed = {
    ...first,
    externalId: "demo-closed",
    title: "Closed Role Example",
    normalizedTitle: "closed role example",
    fingerprint: "demo-closed",
    closedAt: now,
  };
  const inserted = await db
    .insert(jobs)
    .values([...rows, closed])
    .returning({ id: jobs.id, title: jobs.title, companyId: jobs.companyId });

  // Three promoted roles for the home carousel (already approved), and a week of activity so
  // the Trending feed has something to rank.
  const byTitle = (t: string) => inserted.find((j) => j.title === t);
  const promo = [
    {
      title: "Senior Backend Engineer",
      headline: "Build the event backbone 4 million orders run on",
      pitch: "Go, PostgreSQL and Kafka with a small senior team. Hybrid in New York, pay listed.",
    },
    {
      title: "Senior Data Engineer",
      headline: "Own the data platform analysts actually trust",
      pitch: "Shape how a growing analytics team works, end to end. Remote across the US.",
    },
    {
      title: "Product Designer",
      headline: "Design tools nurses use every shift",
      pitch: "Research to shipped UI on a team of six that cares about clear writing.",
    },
  ];
  const promoRows = promo.flatMap((p) => {
    const job = byTitle(p.title);
    return job
      ? [
          {
            companyId: job.companyId,
            jobId: job.id,
            headline: p.headline,
            pitch: p.pitch,
            status: "approved",
            startsAt: new Date(now.getTime() - 86_400_000),
            endsAt: new Date(now.getTime() + 13 * 86_400_000),
            impressions: 1200,
            clicks: 84,
          },
        ]
      : [];
  });
  if (promoRows.length) await db.insert(promotions).values(promoRows);
  const activity = inserted.slice(0, 6).flatMap((j, i) =>
    Array.from({ length: 12 - i * 2 }, (_, k): typeof events.$inferInsert => ({
      jobId: j.id,
      type: k % 3 === 0 ? "save" : "view",
      at: new Date(now.getTime() - (k % 6) * 86_400_000),
    })),
  );
  if (activity.length) await db.insert(events).values(activity);
  return rows.length;
}
