/**
 * Plain-language job search. People can type what they want the way they'd say it ("senior remote
 * backend job using Go and Kubernetes, over $180k, posted this week") and we read it into the same
 * filters the search form has, plus the skills it names, which rank jobs through the skill
 * dictionary that matches profiles to listings. No model call: rules only, so it is instant, free,
 * and the result is shown back as plain filters that people can check and change.
 */
import {
  MAX_SKILLS,
  REMOTE_LABEL,
  SENIORITY_LABEL,
  TOP_CITIES,
  type SearchParams,
} from "@samepath/search";
import { skillLabel, skillMatches } from "./skill-text.js";

export interface PlainSearch {
  /** The search to run: the typed words read into filters, keyword and skills. */
  params: SearchParams;
  /** What we understood, one short label per filter, in reading order. */
  understood: string[];
}

type Remote = SearchParams["remote"][number];
type Seniority = SearchParams["seniority"][number];
type Posted = NonNullable<SearchParams["posted"]>;

/** Spans are cut by overwriting them with spaces, so later rules don't read them twice. */
class Text {
  constructor(public value: string) {}
  /** Find every match, cut it, and return the matches. */
  take(re: RegExp): RegExpExecArray[] {
    const g = new RegExp(re.source, re.flags.includes("g") ? re.flags : `${re.flags}g`);
    const found = [...this.value.matchAll(g)];
    for (const m of found) this.cut(m.index, m[0].length);
    return found;
  }
  cut(start: number, length: number) {
    this.value = this.value.slice(0, start) + " ".repeat(length) + this.value.slice(start + length);
  }
}

const REMOTE_RULES: [RegExp, Remote][] = [
  [
    /\b(?:fully |100% )?remote(?:[- ]first|[- ]only| friendly)?\b|\bwork(?:ing)? from (?:home|anywhere)\b|\bwfh\b/i,
    "remote",
  ],
  [/\bhybrid\b/i, "hybrid"],
  [/\b(?:on[- ]?site|in[- ](?:the[- ])?office|in[- ]person)\b/i, "onsite"],
];

// Managers and leads are a seniority of their own in listings ("Senior Engineering Manager" is a
// manager), so with those words a level is left in the keyword rather than made a filter.
const LEADS = /\b(?:manager|lead|director|head|vp|chief)\b/i;

// "Mid-level" is dropped rather than filtered: most listings don't state a level at all.
const SENIORITY_RULES: [RegExp, Seniority | null][] = [
  [/\binterns?(?:hips?)?\b|\bco-?op\b/i, "intern"],
  [
    /\b(?:junior|jr\.?|entry[- ]level|new[- ]grad(?:uate)?s?|early[- ]career|first job)\b/i,
    "entry",
  ],
  [/\bmid(?:[- ]?(?:level|senior(?:ity)?|career))?\b/i, null],
  [/\b(?:senior|sr\.?)(?=\s|$|,)/i, "senior"],
  [/\bstaff\b/i, "staff"],
  [/\bprincipal\b/i, "principal"],
];

const POSTED_RULES: [RegExp, Posted][] = [
  [
    /\b(?:(?:posted|added|listed) )?(?:today|(?:in the |within the )?(?:past|last) (?:24 hours|day))\b/i,
    "1",
  ],
  [
    /\b(?:(?:posted|added|listed) )?(?:this week|(?:in the |within the )?(?:past|last) (?:7 days|week))\b/i,
    "7",
  ],
  [
    /\b(?:(?:posted|added|listed) )?(?:this month|(?:in the |within the )?(?:past|last) (?:30 days|month))\b/i,
    "30",
  ],
];
const POSTED_LABEL: Record<Posted, string> = {
  "1": "Posted in the past day",
  "7": "Posted in the past week",
  "30": "Posted in the past month",
};

const NEWEST = /\b(?:newest|latest|most recent|freshest)(?: (?:ones|jobs|first))?\b/i;
const BEST_PAID = /\b(?:highest|best|top|high|well)[- ]pa(?:id|ying)\b/i;
const PAID =
  /\b(?:with (?:a |the )?(?:listed |posted )?(?:salary|pay)(?: range)?(?: listed| shown| posted)?|(?:that|which) (?:lists?|shows?|posts?) (?:the |a )?(?:salary|pay)(?: range)?|pay transparency)\b/i;

// "$150k", "150K+", "over $180,000", "$120-160k", "$60/hr". A number counts as pay only with a
// dollar sign or a "k".
const SALARY =
  /(?:\b(?:over|above|at least|min(?:imum)?(?: of)?|more than|from|starting at|paying|pays|that pays|salary(?: of)?)\s+)?(\$\s?)?\b(\d+(?:[.,]\d+)*)\s?(k\b)?\+?(?:\s?(?:-|–|to)\s?\$?\s?\d+(?:[.,]\d+)*\s?k?\b\+?)?(\s?(?:\/\s?(?:hr|hour|h)\b|an hour|per hour|hourly)|\s?(?:\/\s?(?:yr|year)\b|a year|per year|annually|base))?/gi;

const EXPERIENCE = /\b\d+\+?\s*(?:-\s*\d+\s*)?(?:years?|yrs?)(?: of)?(?: experience| exp)?\b/gi;

// Cities beyond the landing-page list that people often type in lower case.
const CITIES = [
  ...TOP_CITIES,
  "London",
  "Berlin",
  "Toronto",
  "Vancouver",
  "Dublin",
  "Paris",
  "Amsterdam",
  "Munich",
  "Zurich",
  "Singapore",
  "Sydney",
  "Bangalore",
  "Tel Aviv",
  "Portland",
  "Miami",
  "San Diego",
  "San Jose",
  "Palo Alto",
  "Mountain View",
  "Pittsburgh",
  "Philadelphia",
];
const CITY_ALIASES: [RegExp, string][] = [
  [/\bnyc\b|\bnew york city\b/i, "New York"],
  [/\bsf\b|\bbay area\b|\bsan fran\b/i, "San Francisco"],
  [/\bla\b(?= |$|,)/, "Los Angeles"],
  [/\bdc\b|\bd\.c\.?/i, "Washington"],
];
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const CITY_RE = new RegExp(`\\b(?:${CITIES.map(escape).join("|")})\\b`, "i");
// "in Lisbon", "near Austin, TX": capitalized words after a place word.
const PLACE =
  /\b(?:in|near|around|based in|located in|close to)\s+((?:[A-Z][\w.'-]*)(?:\s+[A-Z][\w.'-]*){0,2}(?:,\s*[A-Z]{2}\b)?)/;

/** Words that carry no meaning for search once the filters are taken out. */
const FILLER = new Set(
  (
    "i i'm im i'd id i've me my mine we our us you your a an the some any this that these those " +
    "looking look searching search find show get give want wanna need like love prefer would could " +
    "can please something anything job jobs role roles position positions opening openings " +
    "opportunity opportunities gig work working as at with using use uses and or of to for in on " +
    "by from into where which who that's is are be been being am it its there here " +
    "doing do does heavy focus focused mostly ideally preferably maybe also plus experience " +
    "experienced exp skills skill stack tech company companies startup startups team teams level " +
    "pay pays paying paid salary salaries ideally hiring hire now new open currently based near " +
    "around close located place places city remote"
  ).split(" "),
);

// A skill right before one of these is part of the role, so it stays in the keyword too.
const ROLE_NOUN =
  /^\s*(?:engineers?|developers?|devs?|designers?|managers?|scientists?|analysts?|architects?|researchers?|leads?|specialists?|consultants?|administrators?|admins?|programmers?|engineering|development)\b/i;

/** Reads like a request rather than a keyword: long, or a short one with words we understand. */
export function looksPlain(q: string): boolean {
  const words = q.trim().split(/\s+/).filter(Boolean);
  if (words.length < 3) return false;
  // Search syntax ("rust" -crypto, "a" or "b") means the person wants exactly that.
  if (/["]|(?:^|\s)-\w|\bor\b(?=\s+")/i.test(q)) return false;
  return true;
}

const money = (n: number) =>
  n >= 1000 ? `$${Math.round(n / 1000)}K+` : `$${n.toLocaleString("en-US")}+`;

/**
 * Read the keyword box as a plain-language request. Returns null when it isn't one (short keyword
 * searches and search syntax are left alone), or when nothing in it maps to a filter or skill.
 */
export function understandSearch(p: SearchParams): PlainSearch | null {
  if (p.exact || p.titleOnly || !p.q || !looksPlain(p.q)) return null;
  const original = p.q;
  const t = new Text(original);
  const understood: string[] = [];
  const next: SearchParams = { ...p, remote: [...p.remote], seniority: [...p.seniority] };
  let extracted = 0;

  // Pay first, so "$150k" isn't read by anything else.
  if (!next.salary) {
    for (const m of t.value.matchAll(SALARY)) {
      const [whole, dollar, digits, k, unit] = m;
      if (!dollar && !k) continue;
      if (/^401$/.test(digits ?? "") && k) continue;
      let n = Number((digits ?? "").replace(/,/g, ""));
      if (!Number.isFinite(n) || n <= 0) continue;
      if (k) n *= 1000;
      const hourly = unit && /h/i.test(unit) && !/year|yr|annual|base/i.test(unit);
      if (hourly) n *= 2080;
      else if (n < 1000) n *= 1000; // "$150" in a job search means $150K
      n = Math.min(1_000_000, Math.floor(n / 1000) * 1000);
      if (n < 10_000) continue;
      next.salary = n;
      t.cut(m.index, whole.length);
      extracted++;
      break;
    }
  }
  if (next.salary && next.salary !== p.salary) understood.push(`${money(next.salary)} a year`);

  t.take(EXPERIENCE);

  if (!next.paid && t.take(PAID).length) {
    next.paid = true;
    understood.push("Lists pay");
    extracted++;
  }

  for (const [re, level] of POSTED_RULES) {
    if (t.take(re).length && !next.posted) {
      next.posted = level;
      understood.push(POSTED_LABEL[level]);
      extracted++;
    }
  }

  if (!next.sort) {
    if (t.take(BEST_PAID).length) {
      next.sort = "salary";
      understood.push("Highest salary first");
      extracted++;
    } else if (t.take(NEWEST).length) {
      next.sort = "newest";
      understood.push("Newest first");
      extracted++;
    }
  }

  for (const [re, mode] of REMOTE_RULES) {
    if (t.take(re).length) {
      extracted++;
      if (!next.remote.includes(mode)) {
        next.remote.push(mode);
        understood.push(REMOTE_LABEL[mode] ?? mode);
      }
    }
  }

  if (!next.l) {
    let city: string | undefined;
    for (const [re, name] of CITY_ALIASES) {
      const m = re.exec(t.value);
      if (m) {
        city = name;
        t.cut(m.index, m[0].length);
        break;
      }
    }
    if (!city) {
      const m = CITY_RE.exec(t.value);
      if (m) {
        city = CITIES.find((c) => c.toLowerCase() === m[0].toLowerCase());
        t.cut(m.index, m[0].length);
      }
    }
    if (!city) {
      const m = PLACE.exec(t.value);
      const place = m?.[1]?.replace(/[.,]+$/, "");
      // "in Python" or "in Go" names a skill, not a place.
      if (m && place && !skillMatches(place).length && !/^remote$/i.test(place)) {
        city = place;
        t.cut(m.index, m[0].length);
      }
    }
    if (city) {
      next.l = city;
      understood.push(`In ${city}`);
      extracted++;
    }
  }

  // Levels: only when the rest doesn't name a lead role (see LEADS).
  const leads = LEADS.test(t.value);
  for (const [re, level] of SENIORITY_RULES) {
    if (!re.test(t.value)) continue;
    if (level && leads) continue;
    t.take(re);
    extracted++;
    if (level && !next.seniority.includes(level)) {
      next.seniority.push(level);
      understood.push(SENIORITY_LABEL[level] ?? level);
    }
  }

  // Skills, through the same dictionary that matches profiles to listings. A skill that names the
  // role ("Python developer", "iOS engineer") stays in the keyword as well.
  const skills = new Set(p.skills ?? []);
  for (const { key, index, length } of skillMatches(t.value)) {
    skills.add(key);
    if (!ROLE_NOUN.test(t.value.slice(index + length))) t.cut(index, length);
  }
  const newSkills = [...skills].filter((s) => !(p.skills ?? []).includes(s));
  if (newSkills.length) extracted++;
  next.skills = skills.size ? [...skills].slice(0, MAX_SKILLS) : undefined;

  // What's left is the role: drop filler words and stray punctuation.
  const role = t.value
    .replace(/[^\p{L}\p{N}+#./' -]+/gu, " ")
    .split(/\s+/)
    .map((w) => w.replace(/^[.'/-]+|[.'/-]+$/g, ""))
    .filter((w) => w && !FILLER.has(w.toLowerCase()) && !/^\d+$/.test(w))
    .join(" ")
    .toLowerCase();
  next.q = role;
  if (!extracted && role === original.toLowerCase()) return null;
  if (!role && !next.skills?.length && !extracted) return null;
  if (role) understood.unshift(`“${role}”`);
  if (next.skills?.length) understood.push(`Skills: ${next.skills.map(skillLabel).join(", ")}`);
  next.page = undefined;
  return { params: next, understood };
}
