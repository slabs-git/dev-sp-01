/* global process, fetch, AbortSignal, URL, console, setTimeout */
// One-off: find each candidate employer's live job board (the cloud sandbox can't reach ATS hosts).
// Reads data/seeds/candidates/*.txt ("Name|domain|hints|industry"), tries in order:
//   1. hint boards ("wd:tenant/wdN/site gh:slug lv:slug ab:slug sr:id wk:slug")
//   2. links to a known ATS on the company's own careers pages
//   3. Workday tenant/pod/site guesses
// and keeps the first board that lists at least one job.
// Writes <out>/discovered.csv, <out>/report.md and <out>/log.txt.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const OUT = process.argv[2] ?? "out";
const ONLY = process.argv[3]; // optional: a file stem (e.g. "healthcare") or a domain, for test runs
const DIR = "data/seeds/candidates";
const UA = "Mozilla/5.0 (compatible; SamepathBoardCheck/1.0; +https://samepath.io)";
mkdirSync(OUT, { recursive: true });
const logLines = [];
const log = (s) => {
  logLines.push(s);
  console.log(s);
};

const INDUSTRY_BY_FILE = {
  healthcare: "healthcare",
  retail: "retail",
  hospitality: "hospitality",
  finance: "finance",
  logistics: "logistics",
  manufacturing: "manufacturing",
  energy: "energy",
  professional_services: "professional_services",
  education: "education",
  government: "government",
  nonprofit: "nonprofit",
  consumer_media: "consumer",
};

const candidates = [];
for (const f of readdirSync(DIR).filter((f) => f.endsWith(".txt"))) {
  const stem = f.replace(/\.txt$/, "");
  for (const line of readFileSync(join(DIR, f), "utf8").split("\n")) {
    if (!line.trim() || line.startsWith("#")) continue;
    const [name, domain, hints = "", industry = ""] = line.split("|").map((s) => s.trim());
    if (ONLY && ONLY !== stem && ONLY !== domain) continue;
    candidates.push({ name, domain, hints, industry: industry || INDUSTRY_BY_FILE[stem] });
  }
}
log(`${candidates.length} candidates`);

const existing = new Set(
  readFileSync("data/seeds/companies.csv", "utf8")
    .trim()
    .split("\n")
    .slice(1)
    .map((r) => r.split(",")[1]),
);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/** Workday rate-limits hard (429) when hit in parallel: one shared, paced queue for all its hosts. */
const WD_GAP = 150;
let wdNext = 0;
async function pace(url) {
  if (!url.includes(".myworkdayjobs.com")) return;
  const now = Date.now();
  const at = Math.max(now, wdNext);
  wdNext = at + WD_GAP;
  if (at > now) await sleep(at - now);
}

async function req(url, init = {}, ms = 15000) {
  for (let attempt = 0; ; attempt++) {
    await pace(url);
    const res = await req1(url, init, ms);
    if (res.status !== 429 || attempt >= 4) return res;
    const after = Number(res.headers?.get?.("retry-after")) || 0;
    if (url.includes(".myworkdayjobs.com")) wdNext = Math.max(wdNext, Date.now() + 3000);
    await sleep(Math.max(after * 1000, 2000 * 2 ** attempt));
  }
}
async function req1(url, init, ms) {
  try {
    const res = await fetch(url, {
      ...init,
      headers: { "user-agent": UA, accept: "application/json, text/html", ...(init.headers ?? {}) },
      signal: AbortSignal.timeout(ms),
    });
    return res;
  } catch (err) {
    return { ok: false, status: 0, error: String(err?.cause?.code ?? err?.name ?? err) };
  }
}
async function json(url, init) {
  const res = await req(url, init);
  if (!res.ok) return { status: res.status, body: null };
  try {
    return { status: res.status, body: await res.json() };
  } catch {
    return { status: res.status, body: null };
  }
}

/** Count open jobs on a board; 0 when it doesn't exist or is empty. */
const COUNT = {
  async workday(slug) {
    const [tenant, pod, site] = slug.split("/");
    const r = await json(
      `https://${tenant}.${pod}.myworkdayjobs.com/wday/cxs/${tenant}/${site}/jobs`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ appliedFacets: {}, limit: 20, offset: 0, searchText: "" }),
      },
    );
    return r.body?.total ?? r.body?.jobPostings?.length ?? 0;
  },
  async greenhouse(slug) {
    const r = await json(`https://boards-api.greenhouse.io/v1/boards/${slug}/jobs`);
    return r.body?.jobs?.length ?? 0;
  },
  async lever(slug) {
    const r = await json(`https://api.lever.co/v0/postings/${slug}?mode=json`);
    return Array.isArray(r.body) ? r.body.length : 0;
  },
  async ashby(slug) {
    const r = await json(`https://api.ashbyhq.com/posting-api/job-board/${slug}`);
    return r.body?.jobs?.length ?? 0;
  },
  async smartrecruiters(slug) {
    const r = await json(`https://api.smartrecruiters.com/v1/companies/${slug}/postings?limit=1`);
    return r.body?.totalFound ?? 0;
  },
  async workable(slug) {
    const r = await json(`https://apply.workable.com/api/v1/widget/accounts/${slug}`);
    return r.body?.jobs?.length ?? 0;
  },
};
const HINT_ATS = {
  wd: "workday",
  gh: "greenhouse",
  lv: "lever",
  ab: "ashby",
  sr: "smartrecruiters",
  wk: "workable",
};

/** ATS links we can read, and ones we can't yet (reported for later sources). */
const LINKS = [
  [
    "workday",
    /([a-z0-9-]+)\.(wd\d+)\.myworkdayjobs\.com\/(?:[a-z]{2}-[A-Z]{2}\/)?([A-Za-z0-9_-]+)/g,
    (m) => `${m[1].toLowerCase()}/${m[2]}/${m[3]}`,
  ],
  [
    "greenhouse",
    /(?:boards|job-boards)(?:\.eu)?\.greenhouse\.io\/(?:embed\/job_board\?for=)?([A-Za-z0-9_-]+)/g,
    (m) => m[1].toLowerCase(),
  ],
  [
    "greenhouse",
    /boards-api\.greenhouse\.io\/v1\/boards\/([A-Za-z0-9_-]+)/g,
    (m) => m[1].toLowerCase(),
  ],
  ["lever", /jobs\.lever\.co\/([A-Za-z0-9_-]+)/g, (m) => m[1].toLowerCase()],
  ["ashby", /jobs\.ashbyhq\.com\/([A-Za-z0-9_.%-]+)/g, (m) => m[1]],
  ["smartrecruiters", /(?:jobs|careers)\.smartrecruiters\.com\/([A-Za-z0-9_-]+)/g, (m) => m[1]],
  ["workable", /apply\.workable\.com\/([A-Za-z0-9_-]+)/g, (m) => m[1].toLowerCase()],
];
const OTHER = [
  ["icims", /[a-z0-9-]+\.icims\.com/],
  [
    "oracle",
    /[a-z0-9-]+\.fa\.[a-z0-9-]+\.oraclecloud\.com|oraclecloud\.com\/hcmUI\/CandidateExperience/,
  ],
  ["taleo", /[a-z0-9-]+\.taleo\.net/],
  ["successfactors", /successfactors\.(com|eu)|jobs\.sap\.com|career[0-9]*\.successfactors/],
  ["phenom", /phenompeople\.com|cdn\.phenompeople/],
  ["eightfold", /eightfold\.ai/],
  ["jobvite", /jobs\.jobvite\.com/],
  ["ukg", /ultipro\.com|ukg\.net/],
  ["adp", /workforcenow\.adp\.com|recruiting\.adp\.com/],
  ["paylocity", /recruiting\.paylocity\.com/],
  ["avature", /avature\.net/],
  ["brassring", /brassring\.com/],
  ["dayforce", /dayforcehcm\.com/],
  ["paradox", /paradox\.ai/],
  ["usajobs", /usajobs\.gov/],
  ["governmentjobs", /governmentjobs\.com/],
  ["jobs2web", /jobs2web|rmkcdn\.successfactors/],
];

const PAGES = (d) => [
  `https://${d}/careers`,
  `https://careers.${d}`,
  `https://jobs.${d}`,
  `https://${d}/careers/`,
  `https://www.${d}/careers`,
  `https://${d}/jobs`,
  `https://${d}`,
];

async function scrape(c) {
  const found = [];
  const other = new Set();
  const seen = new Set();
  const queue = PAGES(c.domain);
  let fetched = 0;
  while (queue.length && fetched < 10) {
    const url = queue.shift();
    if (seen.has(url)) continue;
    seen.add(url);
    const res = await req(url, { headers: { accept: "text/html" } }, 12000);
    fetched++;
    if (!res.ok) continue;
    let html = "";
    try {
      html = (await res.text()).slice(0, 2_000_000);
    } catch {
      continue;
    }
    const text = `${res.url} ${html}`;
    for (const [ats, re, slug] of LINKS) {
      for (const m of text.matchAll(re)) found.push([ats, slug(m)]);
    }
    for (const [name, re] of OTHER) if (re.test(text)) other.add(name);
    if (found.length) break;
    // Follow a few career-ish links from this page, once.
    if (queue.length < 12) {
      for (const m of html.matchAll(/href="([^"#]+)"/g)) {
        const href = m[1];
        if (!/career|jobs|join-us|work-with-us|employment/i.test(href)) continue;
        try {
          const abs = new URL(href, res.url).toString();
          if (!seen.has(abs) && !queue.includes(abs)) queue.push(abs);
        } catch {
          /* bad href */
        }
        if (queue.length >= 12) break;
      }
    }
  }
  const skip = new Set(["embed", "v1", "careers", "jobs", "en-us", "job"]);
  return {
    found: [
      ...new Map(
        found.filter(([, s]) => s && !skip.has(s.toLowerCase())).map((f) => [f.join(":"), f]),
      ).values(),
    ],
    other: [...other],
  };
}

const PODS = ["wd1", "wd5", "wd12", "wd108", "wd3", "wd115", "wd501", "wd503"];
function tenants(c) {
  const stem = c.domain.split(".")[0].toLowerCase();
  const compact = c.name
    .toLowerCase()
    .replace(/&/g, "and")
    .replace(/[^a-z0-9]/g, "");
  const first = c.name.toLowerCase().split(/[^a-z0-9]+/)[0];
  return [
    ...new Set([stem, stem.replace(/-/g, ""), compact, first].filter((t) => t && t.length > 1)),
  ].slice(0, 1);
}
function sites(tenant) {
  const T = tenant.charAt(0).toUpperCase() + tenant.slice(1);
  return [
    ...new Set([
      "External",
      "Careers",
      "External_Careers",
      "ExternalCareers",
      `${T}Careers`,
      `${T}_Careers`,
      `${T}`,
      `${tenant}`,
      "careers",
      "Search",
      "en-US",
    ]),
  ];
}

/** Find a Workday board by guessing. A tenant's root page redirects to its default site. */
async function guessWorkday(c, deadline) {
  for (const tenant of tenants(c)) {
    for (const pod of PODS) {
      if (Date.now() > deadline) return null;
      const host = `${tenant}.${pod}.myworkdayjobs.com`;
      const res = await req(
        `https://${host}/`,
        { redirect: "manual", headers: { accept: "text/html" } },
        8000,
      );
      if (res.status === 0) continue; // no such host
      const loc = res.headers?.get?.("location") ?? "";
      const m =
        loc.match(/myworkdayjobs\.com\/(?:[a-z]{2}-[A-Z]{2}\/)?([A-Za-z0-9_-]+)/) ??
        loc.match(/^\/(?:[a-z]{2}-[A-Z]{2}\/)?([A-Za-z0-9_-]+)/);
      const tries = m ? [m[1]] : [];
      if (DIAG < 80) {
        DIAG++;
        log(`  diag ${host} -> ${res.status} ${loc}`);
      }
      // A live tenant answers; an unknown one usually 404s or redirects to a Workday error page.
      if (res.status >= 500 || res.status === 404) continue;
      for (const site of [...tries, ...sites(tenant)]) {
        const n = await COUNT.workday(`${tenant}/${pod}/${site}`);
        if (n > 0)
          return { ats: "workday", slug: `${tenant}/${pod}/${site}`, jobs: n, via: "guess" };
      }
      if (tries.length || res.status === 200) break; // tenant lives on this pod; don't try others
    }
  }
  return null;
}
let DIAG = 0;

async function discover(c) {
  const hints = c.hints
    .split(/\s+/)
    .filter(Boolean)
    .map((h) => {
      const i = h.indexOf(":");
      return [HINT_ATS[h.slice(0, i)], h.slice(i + 1)];
    })
    .filter(([ats]) => ats);
  for (const [ats, slug] of hints) {
    const n = await COUNT[ats](slug);
    if (n > 0) return { ats, slug, jobs: n, via: "hint" };
  }
  const page = await scrape(c);
  for (const [ats, slug] of page.found) {
    const n = await COUNT[ats](slug);
    if (n > 0) return { ats, slug, jobs: n, via: "careers page", other: page.other };
  }
  // Guessing Workday tenants proved slow and rate-limited (429/406), so it is off by default.
  const wd = process.env.GUESS_WORKDAY ? await guessWorkday(c, Date.now() + 75_000) : null;
  if (wd) return { ...wd, other: page.other };
  return { other: page.other, links: page.found.map((f) => f.join(":")) };
}

// Small pool: be polite to each host and keep the whole run well under the job timeout.
const results = new Array(candidates.length);
let next = 0;
const STOP_AT = Date.now() + Number(process.env.DISCOVER_MINUTES ?? 95) * 60_000;
async function worker() {
  while (next < candidates.length && Date.now() < STOP_AT) {
    const i = next++;
    const c = candidates[i];
    let r;
    try {
      r = await discover(c);
    } catch (err) {
      r = { error: String(err) };
    }
    results[i] = { ...c, ...r };
    log(
      `${c.domain.padEnd(32)} ${r.ats ? `${r.ats} ${r.slug} ${r.jobs} jobs (${r.via})` : `none${r.other?.length ? ` [${r.other.join(" ")}]` : ""}${r.links?.length ? ` links=${r.links.join(",")}` : ""}${r.error ? ` ${r.error}` : ""}`}`,
    );
  }
}
await Promise.all(Array.from({ length: 32 }, worker));

const hits = results.filter((r) => r.ats);
const csv = ["name,domain,ats,slug,industry,jobs,via,existing"];
for (const r of hits)
  csv.push(
    [
      r.name.replace(/,/g, ""),
      r.domain,
      r.ats,
      r.slug,
      r.industry,
      r.jobs,
      r.via,
      existing.has(r.domain) ? 1 : 0,
    ].join(","),
  );
writeFileSync(join(OUT, "discovered.csv"), csv.join("\n") + "\n");

const byAts = {};
for (const r of hits) byAts[r.ats] = (byAts[r.ats] ?? 0) + 1;
const otherCount = {};
for (const r of results.filter((r) => !r.ats))
  for (const o of r.other ?? []) otherCount[o] = (otherCount[o] ?? 0) + 1;
const byInd = {};
for (const r of hits) byInd[r.industry] = (byInd[r.industry] ?? 0) + 1;
const report = [
  `# Board discovery ${new Date().toISOString()}`,
  "",
  `${hits.length} of ${candidates.length} candidates have a live board we can read; ${hits.reduce((a, r) => a + r.jobs, 0)} open jobs.`,
  "",
  "## By hiring system",
  ...Object.entries(byAts).map(([k, v]) => `- ${k}: ${v}`),
  "",
  "## By industry",
  ...Object.entries(byInd).map(([k, v]) => `- ${k}: ${v}`),
  "",
  "## Misses that use a system we can't read yet",
  ...Object.entries(otherCount)
    .sort((a, b) => b[1] - a[1])
    .map(([k, v]) => `- ${k}: ${v}`),
  "",
  "## Misses",
  ...results
    .filter((r) => !r.ats)
    .map((r) => `- ${r.name} (${r.domain})${r.other?.length ? `: ${r.other.join(", ")}` : ""}`),
];
writeFileSync(join(OUT, "report.md"), report.join("\n") + "\n");
writeFileSync(join(OUT, "log.txt"), logLines.join("\n") + "\n");
console.log(`\n${hits.length} of ${candidates.length} found`);
