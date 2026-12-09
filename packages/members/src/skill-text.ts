/**
 * Finding skills in job text, for matching candidates to a listing. Uses the same dictionary that
 * types skills on cards, plus aliases, so "k8s" on a profile and "Kubernetes" in a listing match.
 */
import { knownSkills } from "./card.js";

/** Different spellings of one skill → the name used for comparing. */
const ALIASES: Record<string, string> = {
  k8s: "kubernetes",
  golang: "go",
  postgres: "postgresql",
  node: "node.js",
  nodejs: "node.js",
  next: "next.js",
  ml: "machine learning",
  gcp: "google cloud",
  "google cloud platform": "google cloud",
  js: "javascript",
  ts: "typescript",
};

/** Skills that are also ordinary words; in job text they count only in this exact spelling. */
const CASE_SENSITIVE: Record<string, string> = {
  go: "Go",
  r: "R",
  c: "C",
  excel: "Excel",
  rest: "REST",
  swift: "Swift",
  spring: "Spring",
  rails: "Rails",
  ruby: "Ruby",
  growth: "Growth",
  sketch: "Sketch",
  discovery: "Discovery",
  operations: "Operations",
  management: "Management",
  communication: "Communication",
  security: "Security",
  networking: "Networking",
  scheduling: "Scheduling",
  forecasting: "Forecasting",
  pricing: "Pricing",
  testing: "Testing",
  apis: "APIs",
  hiring: "Hiring",
  coaching: "Coaching",
  leadership: "Leadership",
  analytics: "Analytics",
  statistics: "Statistics",
  illustration: "Illustration",
  frontend: "Frontend",
  ios: "iOS",
};

/** Words that are never worth matching on their own. */
const SKIP = new Set(["node", "ml", "ts", "js", "next"]);

/** The comparable form of a skill name: lower case, with aliases folded together. */
export function skillKey(name: string): string {
  const k = name.trim().toLowerCase();
  return ALIASES[k] ?? k;
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\/#-]/g, "\\$&");

let patterns: { key: string; re: RegExp }[] | undefined;
function compiled() {
  patterns ??= knownSkills()
    .filter((s) => !SKIP.has(s))
    .map((s) => {
      const exact = CASE_SENSITIVE[s];
      // Word edges that also work for names ending in symbols (c++, c#, ci/cd, node.js).
      const body = escape(exact ?? s);
      return {
        key: skillKey(s),
        re: new RegExp(`(?<![A-Za-z0-9+#])${body}(?![A-Za-z0-9+#])`, exact ? "" : "i"),
      };
    });
  return patterns;
}

/** Skills a job's title and description ask for, as comparable keys (see `skillKey`). */
export function skillsInText(text: string): string[] {
  const found = new Set<string>();
  for (const { key, re } of compiled()) if (re.test(text)) found.add(key);
  return [...found].sort();
}

/**
 * Where skills appear in free text (a typed search), longest first and never overlapping, so
 * "React Native" is one skill rather than React plus a stray word.
 */
export function skillMatches(text: string): { key: string; index: number; length: number }[] {
  const hits: { key: string; index: number; length: number }[] = [];
  for (const { key, re } of compiled()) {
    const m = re.exec(text);
    if (m) hits.push({ key, index: m.index, length: m[0].length });
  }
  hits.sort((a, b) => b.length - a.length || a.index - b.index);
  const out: typeof hits = [];
  for (const h of hits) {
    const clash = out.some((o) => h.index < o.index + o.length && o.index < h.index + h.length);
    if (!clash && !out.some((o) => o.key === h.key)) out.push(h);
  }
  return out.sort((a, b) => a.index - b.index);
}

/** How a skill key reads to people: "postgresql" → "PostgreSQL", "ci/cd" → "CI/CD". */
const LABELS: Record<string, string> = {
  go: "Go",
  sql: "SQL",
  aws: "AWS",
  gcp: "GCP",
  "google cloud": "Google Cloud",
  dbt: "dbt",
  etl: "ETL",
  postgresql: "PostgreSQL",
  mysql: "MySQL",
  graphql: "GraphQL",
  "ci/cd": "CI/CD",
  sre: "SRE",
  ios: "iOS",
  javascript: "JavaScript",
  typescript: "TypeScript",
  "node.js": "Node.js",
  "next.js": "Next.js",
  css: "CSS",
  html: "HTML",
  php: "PHP",
  "c++": "C++",
  "c#": "C#",
  r: "R",
  c: "C",
  nlp: "NLP",
  llms: "LLMs",
  "a/b testing": "A/B testing",
  "power bi": "Power BI",
  bigquery: "BigQuery",
  pytorch: "PyTorch",
  tensorflow: "TensorFlow",
  okrs: "OKRs",
  "b2b saas": "B2B SaaS",
  wfm: "WFM",
  apis: "APIs",
  rest: "REST",
  "ux research": "UX research",
  "ui design": "UI design",
  appsec: "AppSec",
  devops: "DevOps",
  swiftui: "SwiftUI",
  "react native": "React Native",
};

export function skillLabel(key: string): string {
  const k = skillKey(key);
  return LABELS[k] ?? k.charAt(0).toUpperCase() + k.slice(1);
}
