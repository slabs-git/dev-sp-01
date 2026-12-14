/**
 * Resume import: turn the plain text of a resume into draft profile blocks that the member reviews
 * before anything is saved. Runs entirely on our server with no outside service, so the resume never
 * leaves samepath, and the file itself is never stored: only the blocks the member keeps.
 *
 * It's a heuristic reader for the common layouts (section headings, a date range per entry, bullet
 * points), not a full parser. The review step is where the member fixes what it gets wrong.
 */
import type { Db } from "@samepath/db";
import { addBlock, BlockInput, getProfile, type BlockType } from "./profile.js";
import { skillLabel, skillsInText } from "./skill-text.js";

export interface DraftBlock {
  type: BlockType;
  title: string;
  org: string;
  /** YYYY-MM, or "" when the resume doesn't say. */
  start: string;
  end: string;
  outcomes: string[];
  skills: string[];
}

/** The parts of a resume that aren't Milestones: they fill the resume Samepath builds. */
export interface ResumeDetails {
  name: string;
  summary: string;
  email: string;
  phone: string;
  links: string[];
  languages: string;
}

export interface ResumeDraft {
  blocks: DraftBlock[];
  /** Skills listed on the resume that no block mentions, for the member to place. */
  otherSkills: string[];
  details: ResumeDetails;
  /** Headings of sections we didn't read (awards, publications…), so the member knows. */
  skipped: string[];
}

const EMAIL_RE = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/;
const PHONE_RE = /(?:\+\d{1,3}[\s.-]?)?(?:\(\d{2,4}\)[\s.-]?)?\d{2,4}[\s.-]\d{3,4}[\s.-]?\d{0,4}/;
const LINK_RE =
  /\b(?:https?:\/\/)?(?:www\.)?(?:linkedin\.com\/in\/[\w-]+|github\.com\/[\w-]+|gitlab\.com\/[\w-]+|behance\.net\/[\w-]+|dribbble\.com\/[\w-]+|[\w-]+\.(?:dev|io|me|design|portfolio)(?:\/[\w-]*)?)\/?/gi;

/** A first line that reads like a person's name: 2 to 4 words, letters only. */
const NAME_RE = /^[\p{Lu}][\p{L}'’.-]*(?:\s+[\p{L}][\p{L}'’.-]*){1,3}$/u;

/** Name, contact details and links from the top of a resume (before the first heading). */
export function contactOf(
  lines: string[],
): Pick<ResumeDetails, "name" | "email" | "phone" | "links"> {
  const first = lines[0]?.trim() ?? "";
  const name = first.length <= 60 && NAME_RE.test(first) ? first : "";
  const text = lines.join("\n");
  const email = EMAIL_RE.exec(text)?.[0] ?? "";
  const phoneRaw = PHONE_RE.exec(text.replace(EMAIL_RE, " "))?.[0].trim() ?? "";
  const phone = phoneRaw.replace(/\D/g, "").length >= 7 ? phoneRaw : "";
  const links = [
    ...new Set(
      [...text.replace(EMAIL_RE, " ").matchAll(LINK_RE)].map((m) =>
        m[0]
          .replace(/^https?:\/\//i, "")
          .replace(/^www\./i, "")
          .replace(/\/$/, ""),
      ),
    ),
  ].slice(0, 4);
  return { name, email, phone, links };
}

export const MAX_DRAFT_BLOCKS = 20;

type Section = BlockType | "skills" | "summary" | "other";

/** Section headings, matched against a whole short line. */
const HEADINGS: [Section, RegExp][] = [
  [
    "experience",
    /^(?:(?:work|professional|relevant|employment|career|industry)\s+)?(?:experience|history|employment)(?:\s+history)?$|^(?:work|employment|career)$/,
  ],
  [
    "education",
    /^(?:education|academic background|learning|training|courses|education (?:&|and) (?:certifications?|training))$/,
  ],
  [
    "certification",
    /^(?:(?:professional\s+)?certifications?|licen[cs]es?(?: (?:&|and) certifications?)?|certifications? (?:&|and) licen[cs]es?|credentials)$/,
  ],
  ["project", /^(?:(?:personal|selected|side|key|academic|open source)\s+)?projects$/],
  [
    "volunteer",
    /^(?:volunteer(?:ing)?(?: (?:experience|work))?|community(?: involvement| service)?|leadership (?:&|and) (?:volunteering|community))$/,
  ],
  [
    "skills",
    /^(?:(?:technical|core|key|relevant)\s+)?(?:skills|competencies|technologies|tools)(?: (?:&|and) (?:tools|technologies|interests|languages))?$/,
  ],
  ["summary", /^(?:(?:professional|career)\s+)?(?:summary|profile|objective)$|^about(?: me)?$/],
  [
    "other",
    /^(?:awards|honou?rs|publications|interests|hobbies|languages|references|contact(?: information)?|achievements|patents|talks|activities)(?: (?:&|and) \w+)?$/,
  ],
];

function headingOf(line: string): Section | undefined {
  if (line.length > 48) return undefined;
  const t = line
    .toLowerCase()
    .replace(/[:•|_\-–—=*#]+$/g, "")
    .replace(/^[•|_\-–—=*#]+/g, "")
    .replace(/\s+/g, " ")
    .trim();
  for (const [section, re] of HEADINGS) if (re.test(t)) return section;
  return undefined;
}

const MONTHS: Record<string, string> = {
  jan: "01",
  feb: "02",
  mar: "03",
  apr: "04",
  may: "05",
  jun: "06",
  jul: "07",
  aug: "08",
  sep: "09",
  oct: "10",
  nov: "11",
  dec: "12",
  spr: "03",
  sum: "06",
  fal: "09",
  aut: "09",
  win: "12",
};
const MONTH =
  "(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?|spring|summer|fall|autumn|winter)\\.?";
const YEAR = "(?:19|20)\\d{2}";
const DATE = `(?:${MONTH},?\\s+${YEAR}|(?:0?[1-9]|1[0-2])\\/${YEAR}|${YEAR}-(?:0[1-9]|1[0-2])(?!\\d)|${YEAR})`;
const NOW = "(?:present|current(?:ly)?|now|today|ongoing)";
const RANGE_RE = new RegExp(
  `(?<![\\w/])(${DATE})\\s*(?:-|–|—|to|until|→)\\s*(${DATE}|${NOW})(?![\\w/])`,
  "i",
);
const SINGLE_RE = new RegExp(`(?<![\\w/-])(${DATE})(?![\\w/-])`, "i");

/** "Mar 2021" → "2021-03"; a bare year is January as a start and December as an end. */
function toYearMonth(raw: string, edge: "start" | "end"): string {
  const s = raw.toLowerCase().trim();
  const year = /(?:19|20)\d{2}/.exec(s)?.[0] ?? "";
  if (!year) return "";
  let m = /^(\d{4})-(\d{2})$/.exec(s)?.[2] ?? /^(\d{1,2})\//.exec(s)?.[1]?.padStart(2, "0");
  m ??= MONTHS[s.slice(0, 3)];
  return `${year}-${m ?? (edge === "start" ? "01" : "12")}`;
}

interface Dates {
  start: string;
  end: string;
  /** The line with the date text taken out. */
  rest: string;
}

function datesIn(line: string, allowSingle: boolean): Dates | undefined {
  const r = RANGE_RE.exec(line);
  if (r) {
    const end = new RegExp(`^${NOW}$`, "i").test(r[2] ?? "") ? "" : toYearMonth(r[2] ?? "", "end");
    return { start: toYearMonth(r[1] ?? "", "start"), end, rest: line.replace(r[0], " ") };
  }
  if (!allowSingle) return undefined;
  const s = SINGLE_RE.exec(line);
  // A lone date counts only on a short line, so "Grew revenue 40% in 2021" stays an outcome.
  if (s && line.length <= 90) {
    return { start: "", end: toYearMonth(s[1] ?? "", "end"), rest: line.replace(s[0], " ") };
  }
  return undefined;
}

const BULLET_RE = /^\s*(?:[•●▪■◦○∙·‣⁃*➢➤►▸✓✔-]|–|—|\d{1,2}[.)])\s+/;
const isBullet = (line: string) => BULLET_RE.test(line);
const unbullet = (line: string) => line.replace(BULLET_RE, "").trim();

const TITLE_WORDS =
  /\b(?:engineer|developer|programmer|manager|designer|analyst|scientist|lead|director|intern|consultant|specialist|coordinator|assistant|associate|head|officer|architect|administrator|writer|editor|researcher|teacher|tutor|instructor|nurse|representative|founder|co-?founder|owner|vp|president|chief|cto|ceo|cfo|coo|strategist|marketer|recruiter|accountant|technician|advisor|adviser|volunteer|fellow|apprentice|mentor|organizer|member|contractor|freelancer?|sre|devops|product|staff|principal|senior|junior|sr\.?|jr\.?)\b/i;
const DEGREE_WORDS =
  /\b(?:bachelor'?s?|master'?s?|b\.?\s?s\.?c?|b\.?\s?a\.?|m\.?\s?s\.?c?|m\.?\s?a\.?|mba|ph\.?\s?d|associate'?s? (?:degree|of)|diploma|certificate|certification|bootcamp|course|nanodegree|degree|ged|minor|major)\b/i;
const SCHOOL_WORDS =
  /\b(?:university|college|institute|school|academy|polytechnic|coursera|udacity|udemy|edx|bootcamp)\b/i;
const LOCATION_RE =
  /(?:,?\s*\(?\b(?:remote|hybrid|on-?site)\)?|,\s*[A-Z][a-zA-Z .]+,\s*(?:[A-Z]{2}|[A-Z][a-z]+(?: [A-Z][a-z]+)?)|,\s*[A-Z]{2})\s*$/;

const tidy = (s: string) =>
  s
    .replace(/\s+/g, " ")
    .replace(/^[\s,|–—:•·()-]+|[\s,|–—:•·(-]+$/g, "")
    .trim();

const clip = (s: string, max: number) => {
  if (s.length <= max) return s;
  const cut = s.slice(0, max - 1);
  const space = cut.lastIndexOf(" ");
  return `${(space > max * 0.6 ? cut.slice(0, space) : cut).trimEnd()}…`;
};

/** Split a header into title and organisation. */
function titleAndOrg(headerLines: string[], type: BlockType): { title: string; org: string } {
  const parts: string[] = [];
  for (const raw of headerLines) {
    let line = raw.replace(LOCATION_RE, "");
    const at = /^(.+?)\s+(?:at|@)\s+(.+)$/i.exec(line);
    if (at && type !== "education") {
      parts.push(tidy(at[1] ?? ""), tidy(at[2] ?? ""));
      continue;
    }
    line = line.replace(LOCATION_RE, "");
    for (const p of line.split(/\s{3,}|\s[|–—]\s|\s-\s|\t|,\s(?=[A-Z])/)) {
      const t = tidy(p.replace(LOCATION_RE, ""));
      if (t) parts.push(t);
    }
  }
  if (parts.length === 0) return { title: "", org: "" };
  if (parts.length === 1) return { title: parts[0] ?? "", org: "" };
  const looksLikeTitle =
    type === "education" ? (p: string) => DEGREE_WORDS.test(p) : (p: string) => TITLE_WORDS.test(p);
  const looksLikeOrg =
    type === "education"
      ? (p: string) => SCHOOL_WORDS.test(p)
      : (p: string) => !TITLE_WORDS.test(p);
  let ti = parts.findIndex(looksLikeTitle);
  if (ti < 0) ti = type === "education" ? (SCHOOL_WORDS.test(parts[0] ?? "") ? 1 : 0) : 0;
  const rest = parts.filter((_, i) => i !== ti);
  const org = rest.find(looksLikeOrg) ?? rest[0] ?? "";
  return { title: parts[ti] ?? "", org };
}

interface Entry {
  header: string[];
  dates: Dates | undefined;
  body: string[];
}

/** Group a section's lines into entries, each starting at a header with a date. */
function entriesOf(lines: string[], type: BlockType): Entry[] {
  const allowSingle = type !== "experience";
  const dated = lines.map((l) => (isBullet(l) ? undefined : datesIn(l, allowSingle)));
  const entries: Entry[] = [];
  if (dated.some(Boolean)) {
    let current: Entry | undefined;
    // Lines since the last bullet that aren't bullets: candidates for the next entry's header.
    let pending: string[] = [];
    const flush = () => {
      if (current) current.body.push(...pending);
      pending = [];
    };
    lines.forEach((line, i) => {
      const d = dated[i];
      if (d) {
        // Up to two plain lines right above the date line belong to its header ("Title" / "Company").
        const above = pending.slice(-2);
        if (current) current.body.push(...pending.slice(0, pending.length - above.length));
        pending = [];
        current = { header: [...above, d.rest], dates: d, body: [] };
        entries.push(current);
      } else if (isBullet(line)) {
        flush();
        current?.body.push(line);
      } else if (current && current.body.length === 0 && !titleAndOrg(current.header, type).org) {
        // The header has a title but no company yet: a short plain line right after it is the company.
        if (line.length <= 80 && !/[.!?]$/.test(line)) current.header.push(line);
        else current.body.push(line);
      } else {
        pending.push(line);
      }
    });
    flush();
    return entries;
  }
  // No dates at all (common for projects): each plain line followed by bullets starts an entry.
  for (const line of lines) {
    const last = entries[entries.length - 1];
    if (isBullet(line) && last) last.body.push(line);
    else if (!isBullet(line) && (!last || last.body.length > 0 || line.length <= 80))
      entries.push({ header: [line], dates: undefined, body: [] });
    else if (last) last.body.push(line);
  }
  return entries;
}

/** Bullets become outcomes; wrapped lines join the bullet above them. */
function outcomesOf(body: string[]): string[] {
  const out: string[] = [];
  const hasBullets = body.some(isBullet);
  for (const line of body) {
    if (!hasBullets || isBullet(line) || out.length === 0) out.push(unbullet(line));
    else out[out.length - 1] = `${out[out.length - 1] ?? ""} ${line.trim()}`;
  }
  return out
    .map((o) => tidy(o))
    .filter((o) => o.length >= 3)
    .slice(0, 5)
    .map((o) => clip(o, 240));
}

const labelled = (keys: string[]) => keys.map(skillLabel);

/** Read resume text into draft blocks. */
export function parseResume(text: string): ResumeDraft {
  const lines = text
    .replace(/\r\n?/g, "\n")
    .replace(/\u00a0/g, " ")
    .split("\n")
    .map((l) => l.replace(/[^\S\t]+/g, (m) => (m.length >= 3 ? "   " : " ")).trimEnd())
    .map((l) => l.replace(/^\s+/, (m) => (BULLET_RE.test(l) ? "" : m)).trim())
    .filter((l) => l.length > 0);

  const sections: { kind: Section; heading: string; lines: string[] }[] = [];
  const top: string[] = [];
  let current: { kind: Section; heading: string; lines: string[] } | undefined;
  for (const line of lines) {
    const h = headingOf(line);
    if (h) {
      current = { kind: h, heading: line.replace(/[:•|_\-–—=*#\s]+$/g, "").trim(), lines: [] };
      sections.push(current);
    } else if (current) current.lines.push(line);
    else top.push(line);
  }
  const details: ResumeDetails = {
    ...contactOf(top.slice(0, 12)),
    summary: clip(
      sections
        .filter((s) => s.kind === "summary")
        .flatMap((s) => s.lines)
        .map((l) => l.replace(BULLET_RE, "").trim())
        .join(" ")
        .replace(/\s+/g, " ")
        .trim(),
      800,
    ),
    languages: clip(
      sections
        .filter((s) => /^languages?\b/i.test(s.heading) && s.kind === "other")
        .flatMap((s) => s.lines.map((l) => l.replace(BULLET_RE, "").trim()))
        .join(", ")
        .replace(/\s*[,;|]\s*/g, ", ")
        .replace(/(?:,\s*)+/g, ", "),
      200,
    ),
  };
  const skipped = sections
    .filter(
      (s) =>
        s.kind === "other" && s.lines.length > 0 && !/^(?:languages?|contact)\b/i.test(s.heading),
    )
    .map((s) => s.heading);
  // No headings we know: treat the whole thing as work history.
  if (sections.length === 0) sections.push({ kind: "experience", heading: "", lines });

  const blocks: DraftBlock[] = [];
  const listed = new Set<string>();
  for (const s of sections) {
    if (s.kind === "skills") {
      for (const k of skillsInText(s.lines.join("\n"))) listed.add(k);
      continue;
    }
    if (s.kind === "summary" || s.kind === "other" || s.kind === "break") continue;
    const type = s.kind;
    for (const e of entriesOf(s.lines, type)) {
      const { title, org } = titleAndOrg(e.header, type);
      if (!title) continue;
      const outcomes = outcomesOf(e.body);
      let start = e.dates?.start ?? "";
      let end = e.dates?.end ?? "";
      // A certification's lone date is when it was issued, not when it ends (expires).
      if (type === "certification" && !start && end) [start, end] = [end, ""];
      if (start && end && end < start) end = "";
      blocks.push({
        type,
        title: clip(title, 120),
        org: clip(org, 120),
        start,
        end,
        outcomes,
        skills: labelled(skillsInText([title, ...e.body].join("\n"))).slice(0, 20),
      });
      if (blocks.length >= MAX_DRAFT_BLOCKS) break;
    }
  }

  const used = new Set(blocks.flatMap((b) => b.skills.map((x) => x.toLowerCase())));
  const otherSkills = labelled([...listed]).filter((x) => !used.has(x.toLowerCase()));
  return { blocks: blocks.slice(0, MAX_DRAFT_BLOCKS), otherSkills, details, skipped };
}

export type ImportResult =
  | { ok: true; added: number; skipped: number }
  | { ok: false; index: number; field: string; message: string };

const sameBlock = (
  a: { title: string; org: string | null },
  b: { title: string; org: string | null },
) =>
  a.title.trim().toLowerCase() === b.title.trim().toLowerCase() &&
  (a.org ?? "").trim().toLowerCase() === (b.org ?? "").trim().toLowerCase();

/**
 * Save the drafts the member kept. All are checked first, so one bad entry saves nothing and the
 * member can fix it in place. Blocks the profile already has (same title and organisation) are skipped,
 * so importing the same resume twice doesn't double up.
 */
export async function importBlocks(
  db: Db,
  userId: string,
  drafts: BlockInput[],
): Promise<ImportResult> {
  const parsed = [];
  for (const [index, d] of drafts.entries()) {
    const r = BlockInput.safeParse(d);
    if (!r.success) {
      const issue = r.error.issues[0];
      return {
        ok: false,
        index,
        field: String(issue?.path[0] ?? ""),
        message: issue?.message ?? "Check this milestone",
      };
    }
    parsed.push(r.data);
  }
  const existing = (await getProfile(db, userId)).blocks;
  let added = 0;
  for (const b of parsed) {
    if (existing.some((e) => sameBlock(e, { title: b.title, org: b.org }))) continue;
    await addBlock(db, userId, b);
    existing.push({
      ...b,
      id: "",
      org: b.org,
      start: null,
      end: null,
      verified: { domains: [], vouches: [] },
    });
    added++;
  }
  return { ok: true, added, skipped: parsed.length - added };
}
