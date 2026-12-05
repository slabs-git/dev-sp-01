/**
 * Phase 0 spike: pull every seed board, normalize, and measure field coverage per ATS.
 * Writes docs/spikes/ats-coverage.md (the report) and ats-coverage.json (raw numbers).
 */
import { writeFileSync } from "node:fs";
import { jobFingerprint, type AtsType, type NormalizedJob } from "@samepath/core";
import { adapters, Http } from "@samepath/ingest";
import { readSeeds } from "./seeds.js";

interface Stats {
  companies: number;
  companiesFailed: string[];
  jobs: number;
  normalizeErrors: number;
  salaryStructured: number;
  salaryText: number;
  salaryUsd: number;
  location: number;
  remoteKnown: number;
  remote: number;
  employmentKnown: number;
  seniorityKnown: number;
  postedAt: number;
  olderThan45d: number;
  ages: number[];
  duplicateFingerprints: number;
}

const blank = (): Stats => ({
  companies: 0,
  companiesFailed: [],
  jobs: 0,
  normalizeErrors: 0,
  salaryStructured: 0,
  salaryText: 0,
  salaryUsd: 0,
  location: 0,
  remoteKnown: 0,
  remote: 0,
  employmentKnown: 0,
  seniorityKnown: 0,
  postedAt: 0,
  olderThan45d: 0,
  ages: [],
  duplicateFingerprints: 0,
});

const now = Date.now();
const DAY = 86_400_000;
const http = new Http();
const stats = new Map<AtsType, Stats>();
const seeds = readSeeds();

await Promise.all(
  seeds.map(async (seed) => {
    const adapter = adapters[seed.ats];
    if (!adapter) return;
    const s = stats.get(seed.ats) ?? blank();
    stats.set(seed.ats, s);
    let raw: unknown[] | null;
    try {
      raw = await adapter.fetch(seed, http);
    } catch (err) {
      s.companiesFailed.push(`${seed.slug}: ${String(err)}`);
      return;
    }
    if (!raw) {
      s.companiesFailed.push(`${seed.slug}: board not found`);
      return;
    }
    s.companies++;
    const seen = new Set<string>();
    for (const r of raw) {
      let job: NormalizedJob;
      try {
        job = adapter.normalize(r, seed);
      } catch {
        s.normalizeErrors++;
        continue;
      }
      s.jobs++;
      if (job.salary?.origin === "structured") s.salaryStructured++;
      if (job.salary?.origin === "text") s.salaryText++;
      if (job.salary?.currency === "USD") s.salaryUsd++;
      if (job.location) s.location++;
      if (job.remoteType !== "unknown") s.remoteKnown++;
      if (job.remoteType === "remote") s.remote++;
      if (job.employmentType !== "unknown") s.employmentKnown++;
      if (job.seniority !== "unknown") s.seniorityKnown++;
      if (job.postedAt) {
        s.postedAt++;
        const age = (now - job.postedAt.getTime()) / DAY;
        s.ages.push(age);
        if (age > 45) s.olderThan45d++;
      }
      const fp = jobFingerprint(seed.domain, job.title, job.location);
      if (seen.has(fp)) s.duplicateFingerprints++;
      seen.add(fp);
    }
  }),
);

const pct = (n: number, d: number) => (d ? `${((100 * n) / d).toFixed(0)}%` : "–");
const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? (s[Math.floor(s.length / 2)] ?? 0).toFixed(0) : "–";
};

const order: AtsType[] = ["greenhouse", "lever", "ashby"];
const all = order.flatMap((a) => {
  const s = stats.get(a);
  return s ? [[a, s] as const] : [];
});
const total = all.reduce((t, [, s]) => {
  for (const k of Object.keys(t) as (keyof Stats)[]) {
    const v = s[k];
    if (typeof v === "number") (t[k] as number) += v;
  }
  t.ages.push(...s.ages);
  t.companiesFailed.push(...s.companiesFailed);
  return t;
}, blank());

const rows: [string, (s: Stats) => string][] = [
  ["Companies reached", (s) => String(s.companies)],
  ["Jobs", (s) => String(s.jobs)],
  ["Salary, any", (s) => pct(s.salaryStructured + s.salaryText, s.jobs)],
  ["Salary, structured field", (s) => pct(s.salaryStructured, s.jobs)],
  ["Salary, parsed from text", (s) => pct(s.salaryText, s.jobs)],
  ["Salary in USD", (s) => pct(s.salaryUsd, s.jobs)],
  ["Location", (s) => pct(s.location, s.jobs)],
  ["Remote / hybrid / onsite known", (s) => pct(s.remoteKnown, s.jobs)],
  ["Remote", (s) => pct(s.remote, s.jobs)],
  ["Employment type known", (s) => pct(s.employmentKnown, s.jobs)],
  ["Seniority from title", (s) => pct(s.seniorityKnown, s.jobs)],
  ["Posted date", (s) => pct(s.postedAt, s.jobs)],
  ["Median age (days)", (s) => median(s.ages)],
  ["Older than 45 days", (s) => pct(s.olderThan45d, s.postedAt)],
  ["Duplicate fingerprints (same company)", (s) => pct(s.duplicateFingerprints, s.jobs)],
  ["Normalize errors", (s) => String(s.normalizeErrors)],
];

const header = `| Field | ${all.map(([a]) => a.charAt(0).toUpperCase() + a.slice(1)).join(" | ")} | All |`;
const sep = `| --- | ${all.map(() => "---:").join(" | ")} | ---: |`;
const body = rows.map(
  ([label, f]) => `| ${label} | ${all.map(([, s]) => f(s)).join(" | ")} | ${f(total)} |`,
);
const date = new Date().toISOString().slice(0, 10);

const md = `# ATS field coverage spike

Run ${date} against ${seeds.length} seed boards in \`data/seeds/tech-companies.csv\`
(${all.map(([a, s]) => `${s.companies} ${a}`).join(", ")}). Re-run with \`pnpm spike\`.

${header}
${sep}
${body.join("\n")}

Notes:

- "Salary, parsed from text" means no structured pay field was set and \`parseSalaryText\` found a credible range in the description.
- "Older than 45 days" is measured against the quality bar's freshness cutoff, using the feed's own posted or published date.
- Duplicate fingerprints are the same company + normalized title + location appearing more than once on one board.
${total.companiesFailed.length ? `\nBoards that failed:\n\n${total.companiesFailed.map((f) => `- ${f}`).join("\n")}\n` : ""}`;

const outDir = new URL("../../../docs/spikes/", import.meta.url);
writeFileSync(new URL("ats-coverage.md", outDir), md);
writeFileSync(
  new URL("ats-coverage.json", outDir),
  JSON.stringify(
    { date, stats: Object.fromEntries(all.map(([a, s]) => [a, { ...s, ages: undefined }])) },
    null,
    2,
  ) + "\n",
);
console.log(md);
