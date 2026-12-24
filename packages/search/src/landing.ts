import type { SearchParams } from "./params.js";
import { slugify } from "./format.js";

/**
 * SEO landing pages: role families, each also remote-only and per big city (build plan,
 * "SEO engine"). Every page is a saved search with its own copy and URL. Pages with too few
 * open jobs are noindexed and left out of the sitemap so we never publish thin content.
 */
export interface RoleFamily {
  key: string;
  /** Plural for headings: "Data engineer" -> "Data engineer jobs". */
  name: string;
  /** Full-text query in websearch syntax: quoted phrases (adjacent words) joined by "or". */
  query: string;
  blurb: string;
}

export const ROLE_FAMILIES: RoleFamily[] = [
  {
    key: "software-engineer",
    name: "Software engineer",
    query: '"software engineer"',
    blurb: "Backend, frontend and full-stack roles building product at tech companies.",
  },
  {
    key: "frontend-engineer",
    name: "Frontend engineer",
    query: '"frontend" or "front-end"',
    blurb: "Roles building web interfaces in React, TypeScript and modern CSS.",
  },
  {
    key: "backend-engineer",
    name: "Backend engineer",
    query: '"backend" or "back-end"',
    blurb: "Roles building APIs, services and data stores behind the product.",
  },
  {
    key: "full-stack-engineer",
    name: "Full-stack engineer",
    query: '"full stack" or "fullstack"',
    blurb: "Roles that own features end to end, from database to UI.",
  },
  {
    key: "mobile-engineer",
    name: "Mobile engineer",
    query: '"ios" or "android" or "mobile engineer"',
    blurb: "iOS, Android and cross-platform app roles.",
  },
  {
    key: "data-engineer",
    name: "Data engineer",
    query: '"data engineer"',
    blurb: "Roles building the pipelines, warehouses and models analysts rely on.",
  },
  {
    key: "data-scientist",
    name: "Data scientist",
    query: '"data scientist"',
    blurb: "Roles turning data into decisions with statistics, experiments and models.",
  },
  {
    key: "machine-learning-engineer",
    name: "Machine learning engineer",
    query: '"machine learning" or "ml engineer"',
    blurb: "Roles training, evaluating and serving ML models in production.",
  },
  {
    key: "data-analyst",
    name: "Data analyst",
    query: '"data analyst" or "analytics"',
    blurb: "Roles answering business questions with SQL, dashboards and clear writing.",
  },
  {
    key: "product-manager",
    name: "Product manager",
    query: '"product manager"',
    blurb: "Roles deciding what to build next and why, with engineering and design.",
  },
  {
    key: "product-designer",
    name: "Product designer",
    query: '"product designer" or "ux designer"',
    blurb: "Roles shaping how products look, feel and work, from research to UI.",
  },
  {
    key: "devops-engineer",
    name: "DevOps and SRE",
    query: '"devops" or "site reliability" or "sre" or "platform engineer"',
    blurb: "Roles keeping infrastructure fast, reliable and cheap to run.",
  },
  {
    key: "security-engineer",
    name: "Security engineer",
    query: '"security engineer"',
    blurb: "Roles protecting products, infrastructure and customer data.",
  },
  {
    key: "engineering-manager",
    name: "Engineering manager",
    query: '"engineering manager"',
    blurb: "Roles leading engineering teams and growing the people on them.",
  },
  {
    key: "solutions-engineer",
    name: "Solutions engineer",
    query: '"solutions engineer" or "sales engineer" or "solutions architect"',
    blurb: "Technical roles helping customers choose and adopt the product.",
  },
  {
    key: "registered-nurse",
    name: "Registered nurse",
    query: '"registered nurse" or "rn"',
    blurb: "Hospital, clinic and home health nursing roles, from new grads to charge nurses.",
  },
  {
    key: "nursing-assistant",
    name: "Nursing assistant",
    query: '"nursing assistant" or "cna" or "patient care technician"',
    blurb: "Hands-on patient care roles in hospitals, nursing homes and home health.",
  },
  {
    key: "medical-assistant",
    name: "Medical assistant",
    query: '"medical assistant"',
    blurb: "Clinic roles taking vitals, prepping patients and keeping charts in order.",
  },
  {
    key: "pharmacy-technician",
    name: "Pharmacy technician",
    query: '"pharmacy technician"',
    blurb: "Roles filling prescriptions in retail, hospital and mail-order pharmacies.",
  },
  {
    key: "retail-associate",
    name: "Retail associate",
    query: '"retail associate" or "sales associate" or "cashier" or "store associate"',
    blurb: "Store roles on the sales floor, at the register and in the stockroom.",
  },
  {
    key: "store-manager",
    name: "Store manager",
    query: '"store manager" or "assistant store manager"',
    blurb: "Roles running a store: the team, the schedule and the numbers.",
  },
  {
    key: "warehouse-associate",
    name: "Warehouse associate",
    query: '"warehouse" or "picker" or "package handler" or "material handler"',
    blurb: "Picking, packing, loading and shipping roles in warehouses and fulfillment centers.",
  },
  {
    key: "truck-driver",
    name: "Truck driver",
    query: '"truck driver" or "cdl"',
    blurb: "CDL roles driving local, regional and long-haul routes.",
  },
  {
    key: "delivery-driver",
    name: "Delivery driver",
    query: '"delivery driver" or "courier"',
    blurb: "Roles delivering packages, groceries and meals in your area.",
  },
  {
    key: "customer-service",
    name: "Customer service",
    query: '"customer service" or "call center" or "customer support"',
    blurb: "Roles helping customers by phone, chat and email, many of them remote.",
  },
  {
    key: "accountant",
    name: "Accountant",
    query: '"accountant" or "accounting"',
    blurb: "Accounting roles in tax, audit, payables, receivables and the monthly close.",
  },
  {
    key: "teacher",
    name: "Teacher",
    query: '"teacher"',
    blurb: "Teaching roles in schools, early childhood and tutoring.",
  },
  {
    key: "electrician",
    name: "Electrician",
    query: '"electrician"',
    blurb: "Licensed and apprentice electrician roles in construction, facilities and plants.",
  },
  {
    key: "maintenance-technician",
    name: "Maintenance technician",
    query: '"maintenance technician" or "maintenance mechanic" or "hvac"',
    blurb: "Roles keeping buildings, equipment and production lines running.",
  },
  {
    key: "administrative-assistant",
    name: "Administrative assistant",
    query: '"administrative assistant" or "office assistant" or "receptionist"',
    blurb: "Office roles keeping schedules, records and front desks running.",
  },
  {
    key: "cook",
    name: "Cook",
    query: '"cook" or "chef"',
    blurb: "Kitchen roles in restaurants, hotels, hospitals and catering.",
  },
];

export const TOP_CITIES = [
  "New York",
  "San Francisco",
  "Seattle",
  "Austin",
  "Boston",
  "Chicago",
  "Los Angeles",
  "Denver",
  "Washington",
  "Atlanta",
  "Houston",
  "Dallas",
  "Phoenix",
  "Philadelphia",
  "Miami",
];

export interface LandingPage {
  slug: string;
  heading: string;
  blurb: string;
  family: RoleFamily;
  remote: boolean;
  city: string | null;
  params: SearchParams;
}

const base = (q: string): SearchParams => ({
  q,
  l: "",
  remote: [],
  seniority: [],
  category: [],
  industry: [],
  hourly: false,
  salary: undefined,
  paid: false,
  visa: false,
  posted: undefined,
  company: "",
  untracked: false,
  sort: "newest",
  page: undefined,
  titleOnly: true,
});

function build(): LandingPage[] {
  const pages: LandingPage[] = [];
  for (const family of ROLE_FAMILIES) {
    pages.push({
      slug: `${family.key}-jobs`,
      heading: `${family.name} jobs`,
      blurb: family.blurb,
      family,
      remote: false,
      city: null,
      params: base(family.query),
    });
    pages.push({
      slug: `remote-${family.key}-jobs`,
      heading: `Remote ${family.name.charAt(0).toLowerCase()}${family.name.slice(1)} jobs`,
      blurb: family.blurb,
      family,
      remote: true,
      city: null,
      params: { ...base(family.query), remote: ["remote"] },
    });
    for (const city of TOP_CITIES) {
      pages.push({
        slug: `${family.key}-jobs-in-${slugify(city)}`,
        heading: `${family.name} jobs in ${city}`,
        blurb: family.blurb,
        family,
        remote: false,
        city,
        params: { ...base(family.query), l: city },
      });
    }
  }
  return pages;
}

export const LANDING_PAGES: LandingPage[] = build();
const BY_SLUG = new Map(LANDING_PAGES.map((p) => [p.slug, p]));

export function landingPage(slug: string): LandingPage | undefined {
  return BY_SLUG.get(slug);
}

/** Pages need at least this many open jobs to be indexed. */
export const MIN_JOBS_TO_INDEX = 3;
