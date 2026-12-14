import { z } from "zod";

/**
 * What kind of work a job is, across every industry: a coarse family a job seeker would pick
 * from a list. Loosely follows the major groups of the US Standard Occupational Classification,
 * merged where seekers don't draw a line (cooks and servers are one "Food & hospitality").
 */
export const JobCategory = z.enum([
  "software",
  "data",
  "it",
  "design",
  "product",
  "engineering",
  "science",
  "healthcare",
  "sales",
  "marketing",
  "support",
  "finance",
  "people",
  "legal",
  "admin",
  "operations",
  "education",
  "retail",
  "hospitality",
  "logistics",
  "trades",
  "manufacturing",
  "other",
]);
export type JobCategory = z.infer<typeof JobCategory>;

export const JOB_CATEGORY_LABEL: Record<JobCategory, string> = {
  software: "Software engineering",
  data: "Data & AI",
  it: "IT & security",
  design: "Design",
  product: "Product & project management",
  engineering: "Engineering",
  science: "Science & research",
  healthcare: "Healthcare",
  sales: "Sales",
  marketing: "Marketing & communications",
  support: "Customer service",
  finance: "Finance & accounting",
  people: "HR & recruiting",
  legal: "Legal & compliance",
  admin: "Office & administrative",
  operations: "Operations & strategy",
  education: "Education & training",
  retail: "Retail & stores",
  hospitality: "Food & hospitality",
  logistics: "Warehouse, delivery & driving",
  trades: "Skilled trades & maintenance",
  manufacturing: "Manufacturing & production",
  other: "Other",
};

/** The industry a company is in. Unknown industries stay null rather than guessed. */
export const Industry = z.enum([
  "technology",
  "healthcare",
  "finance",
  "retail",
  "hospitality",
  "logistics",
  "manufacturing",
  "energy",
  "education",
  "government",
  "media",
  "professional_services",
  "consumer",
  "nonprofit",
]);
export type Industry = z.infer<typeof Industry>;

export const INDUSTRY_LABEL: Record<Industry, string> = {
  technology: "Technology",
  healthcare: "Healthcare & life sciences",
  finance: "Banking, insurance & finance",
  retail: "Retail",
  hospitality: "Restaurants, hotels & travel",
  logistics: "Transport & logistics",
  manufacturing: "Manufacturing & industrial",
  energy: "Energy & utilities",
  education: "Education",
  government: "Government & public sector",
  media: "Media & entertainment",
  professional_services: "Professional services",
  consumer: "Consumer goods & services",
  nonprofit: "Nonprofit",
};

/**
 * Title rules, checked in order; the first match wins. More specific families come first:
 * "Software Engineer, Payments" is software, "Clinical Data Analyst" is data,
 * "Registered Nurse - Informatics" is healthcare.
 */
const RULES: [RegExp, JobCategory][] = [
  // Software before everything: product companies put industry words in engineering titles.
  [
    /\b(software|frontend|front[- ]end|backend|back[- ]end|full[- ]?stack|mobile|ios|android|web|devops|site reliability|sre|platform|infrastructure|firmware|embedded software|qa automation|test automation|sdet)\b.*\b(engineer|developer|architect|lead)\b|\b(developer|programmer|swe)\b|\bsoftware\b|\bmember of technical staff\b/,
    "software",
  ],
  [
    /\b(data|machine learning|ml|ai|deep learning|analytics|bi|business intelligence)\b.*\b(scientist|engineer|analyst|architect|researcher)\b|\bdata (scien\w*|analyst)\b|\bresearch scientist\b.*\b(ai|ml|machine learning)\b|\bstatistician\b|\bactuar/,
    "data",
  ],
  [
    /\b(security|cyber|it|information technology|help ?desk|desktop support|network|systems administrator|sysadmin|cloud|database administrator|dba)\b.*\b(engineer|analyst|administrator|specialist|technician|architect|support|manager)\b|\bhelp ?desk\b|\bsoc analyst\b|\bdba\b|\bsql server\b/,
    "it",
  ],
  [
    /\b(designer|ux|ui|user experience|user research(er)?|creative director|illustrator|art director|animator)\b/,
    "design",
  ],
  [
    /\b(product (manager|owner|lead|director)|chef de projet|program manager|project manager|technical program|scrum master|pmo)\b/,
    "product",
  ],
  // Clinical roles before generic "technician", "assistant", "manager".
  [
    /\b(nurse|nursing|rn|lpn|lvn|cna|np|physician|doctor|surgeon|hospitalist|anesthesi\w*|crna|pharmac\w*|therapist|therapy|medical assistant|dental|dentist|hygienist|phlebotom\w*|radiolog\w*|sonograph\w*|ultrasound|mri|x.?ray|paramedic|emt|caregiver|home health|patient|clinical|clinician|psychiatr\w*|psycholog\w*|counselor|social worker|veterinar\w*|optometr\w*|midwife|respiratory|surgical tech\w*|sterile processing|medical (coder|coding|billing|records)|health (aide|coach))\b/,
    "healthcare",
  ],
  [
    /\b(teacher|teaching|tutor|instructor|professor|lecturer|faculty|educator|principal of|school|paraprofessional|curriculum|instructional designer|trainer|training (specialist|coordinator|manager)|early childhood|preschool|daycare|child care)\b/,
    "education",
  ],
  [
    /\b(attorney|lawyer|counsel|paralegal|legal|compliance|regulatory affairs|privacy|contracts? manager|aml|kyc)\b/,
    "legal",
  ],
  [
    /\b(account(ant|ing)|controller|auditor|audit|tax|treasury|payroll|bookkeep\w*|accounts (payable|receivable)|billing|financial (analyst|planning|advisor|adviser)|fp&a|finance|investment|portfolio|underwriter|credit analyst|loan officer|mortgage|banker|teller|claims (adjuster|examiner)|insurance agent)\b/,
    "finance",
  ],
  [
    /\b(recruit\w*|talent acquisition|sourcer|human resources|hr|people (partner|operations|ops)|hrbp|benefits|compensation)\b/,
    "people",
  ],
  [
    /\b(customer (service|support|success|care|experience)|call center|contact center|support (specialist|representative|agent|associate)|client services?|member services|technical support)\b/,
    "support",
  ],
  [
    /\b(account executive|sales(?! (associate|floor))|solutions? (architect|engineer)|sales engineer|business development|bdr|sdr|account manager|territory|inside sales|solutions consultant|presales|partnerships?)\b/,
    "sales",
  ],
  [
    /\b(cashier|retail|retail sales|store (manager|associate|team)|sales (associate|floor)|merchandis\w*|stocker|shelf|visual merchandis\w*|key holder|shift lead|stylist|style advisor|pharmacy (associate|cashier)|team member)\b/,
    "retail",
  ],
  [
    /\b(marketing|brand|content|copywriter|communications|public relations|pr manager|seo|social media|growth marketing|market research|demand generation|events? (manager|coordinator)|community manager|editor|writer|journalist)\b/,
    "marketing",
  ],
  [
    /\b(mechanical|electrical|civil|chemical|hardware|aerospace|structural|industrial|manufacturing|process|controls|rf|optical|systems|reliability|quality|test|validation|asic|fpga|silicon|design|field|project) engineer(ing)?\b|\bengineer(ing)?\b/,
    "engineering",
  ],
  [
    /\b(scientist|research(er)?|lab(oratory)?|chemist|biologist|biolog\w*|physicist|geologist|epidemiolog\w*|postdoc\w*)\b/,
    "science",
  ],
  [
    /\b(cook|chef|line cook|prep cook|dishwasher|server(?! \w*(engineer|administrator|developer))|bartender|barista|host(ess)?(?! \w*engineer)|busser|food (service|runner)|restaurant|kitchen|housekeep\w*|room attendant|front desk|concierge|hotel|guest services|catering|baker)\b/,
    "hospitality",
  ],
  [
    /\b(warehouse|forklift|picker|packer|order (picker|selector)|material handler|fulfillment|shipping|receiving|inventory (associate|clerk)|delivery (driver|associate|helper)|courier|demand plann\w*|driver|cdl|truck|dispatcher|logistics|supply chain|freight|loader|unloader|package handler|transportation|fleet|pilot|flight attendant)\b/,
    "logistics",
  ],
  [
    /\b(production (worker|associate|operator|supervisor|technician)|assembly technician|assembler|assembly|machine operator|manufacturing|plant (manager|operator)|fabricat\w*|quality (inspector|control|technician)|operator|packaging)\b/,
    "manufacturing",
  ],
  [
    /\b(electrician|plumber|hvac|carpenter|mechanic|technician|maintenance|welder|machinist|millwright|pipefitter|lineman|line worker|installer|construction|laborer|painter|roofer|landscap\w*|groundskeeper|janitor|custodian|facilities)\b/,
    "trades",
  ],
  [
    /\b(administrative|admin|receptionist|office (manager|assistant|coordinator)|executive assistant|secretary|clerk|data entry|scheduler|coordinator)\b/,
    "admin",
  ],
  [
    /\b(operations|strategy|business analyst|chief of staff|general manager|consultant|analyst|manager|director|program|procurement|purchasing|buyer)\b/,
    "operations",
  ],
];

/** Category from a job title. Anything the rules don't recognise is "other", never a guess. */
export function detectCategory(title: string): JobCategory {
  const t = title
    .toLowerCase()
    .replace(/[()[\],/|–—-]+/g, " ")
    .replace(/\s+/g, " ");
  for (const [re, category] of RULES) if (re.test(t)) return category;
  return "other";
}
