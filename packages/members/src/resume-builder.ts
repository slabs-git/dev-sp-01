/**
 * The resume Samepath builds from a member's Milestones, and a version tailored to one job.
 *
 * Rules only, no AI: tailoring never rewrites what the member wrote. It moves the bullets and skills
 * that match what the job names to the top, keeps work in date order (recruiters read it that way),
 * and reports which of the job's skills the resume covers. Output is a single-column layout that
 * applicant tracking systems read well, as a real-text PDF or plain text.
 */
import { profiles, resumeSettings, tailoredResumes, users, type Db } from "@samepath/db";
import { and, eq, inArray } from "drizzle-orm";
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import { z } from "zod";
import { type BlockType, type ProfileBlock } from "./profile.js";
import { skillKey, skillLabel, skillsInText } from "./skill-text.js";

export interface ResumeItem {
  /** The Milestone id, so the member can hide or show it. */
  id: string;
  title: string;
  org: string;
  dates: string;
  bullets: string[];
  /** Tailored only: how many of the job's skills this item shows. */
  matches: number;
}

export interface ResumeSection {
  key: "experience" | "project" | "education" | "certification" | "volunteer";
  title: string;
  items: ResumeItem[];
}

export interface ResumeDoc {
  name: string;
  headline: string;
  contact: string[];
  summary: string;
  sections: ResumeSection[];
  skills: string[];
  languages: string;
  /** Set when tailored: the job it was tailored to. */
  tailoredFor?: { jobId: string; title: string; company: string } | undefined;
}

export interface TailorReport {
  /** Job skills the resume shows. */
  covered: string[];
  /** Job skills on Milestones the member left off this resume. */
  hidden: string[];
  /** Job skills on no Milestone at all. */
  missing: string[];
}

export interface ResumeSettings {
  name: string;
  summary: string;
  email: string;
  phone: string;
  location: string;
  languages: string;
  links: string[];
  hiddenBlockIds: string[];
}

export const EMPTY_RESUME_SETTINGS: ResumeSettings = {
  name: "",
  summary: "",
  email: "",
  phone: "",
  location: "",
  languages: "",
  links: [],
  hiddenBlockIds: [],
};

const SECTION_ORDER: { key: ResumeSection["key"]; title: string; types: BlockType[] }[] = [
  // Career breaks sit with work, in date order, so there's no unexplained gap.
  { key: "experience", title: "Experience", types: ["experience", "break"] },
  { key: "project", title: "Projects", types: ["project"] },
  { key: "education", title: "Education", types: ["education"] },
  { key: "certification", title: "Certifications", types: ["certification"] },
  { key: "volunteer", title: "Volunteering", types: ["volunteer"] },
];

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "2021-03" to "Mar 2021". */
export function formatMonth(ym: string | null): string {
  if (!ym) return "";
  const [y, m] = ym.split("-");
  const month = MONTHS[Number(m) - 1];
  return month ? `${month} ${y ?? ""}` : (y ?? "");
}

function datesOf(b: ProfileBlock): string {
  const start = formatMonth(b.start);
  const end = formatMonth(b.end);
  if (b.type === "certification") return start || end;
  if (start && end) return start === end ? start : `${start} – ${end}`;
  if (start) return `${start} – Present`;
  return end;
}

/** Newest first; current (no end) above ended; undated last. */
function byDate(a: ProfileBlock, b: ProfileBlock): number {
  const key = (x: ProfileBlock) => (x.start || x.end ? (x.end ?? "9999-12") : "0000-00");
  return key(b).localeCompare(key(a)) || (b.start ?? "").localeCompare(a.start ?? "");
}

const matchCount = (text: string, wanted: Set<string>) =>
  skillsInText(text).filter((k) => wanted.has(k)).length;

/** A stable sort: higher score first, original order kept for ties. */
function rank<T>(items: T[], score: (t: T) => number): T[] {
  return items
    .map((t, i) => ({ t, i, s: score(t) }))
    .sort((a, b) => b.s - a.s || a.i - b.i)
    .map((x) => x.t);
}

export interface BuildInput {
  name: string;
  headline: string;
  settings: ResumeSettings;
  blocks: ProfileBlock[];
  /** Milestones to leave off; defaults to settings.hiddenBlockIds. */
  hidden?: ReadonlySet<string> | undefined;
  /** Tailor to these job skill keys. */
  wanted?: string[] | undefined;
  tailoredFor?: ResumeDoc["tailoredFor"] | undefined;
}

/** Build the resume (tailored when `wanted` is given) and, when tailored, what it covers. */
export function buildResume(input: BuildInput): {
  doc: ResumeDoc;
  report: TailorReport | null;
  /** Tailored only: job skills each Milestone shows, by id, including hidden ones. */
  matches: Record<string, number>;
} {
  const hidden = input.hidden ?? new Set(input.settings.hiddenBlockIds);
  const wanted = input.wanted ? new Set(input.wanted) : null;
  const shown = input.blocks.filter((b) => !hidden.has(b.id));
  const blockMatches = (b: ProfileBlock) => {
    if (!wanted) return 0;
    const keys = new Set([
      ...b.skills.map(skillKey),
      ...skillsInText([b.title, ...b.outcomes].join("\n")),
    ]);
    return [...keys].filter((k) => wanted.has(k)).length;
  };

  const sections: ResumeSection[] = [];
  for (const s of SECTION_ORDER) {
    let blocks = shown.filter((b) => s.types.includes(b.type)).sort(byDate);
    // Work stays in date order; projects and credentials lead with what's relevant.
    if (wanted && s.key !== "experience" && s.key !== "education")
      blocks = rank(blocks, blockMatches);
    if (!blocks.length) continue;
    sections.push({
      key: s.key,
      title: s.title,
      items: blocks.map((b) => ({
        id: b.id,
        title: b.type === "break" && !/break/i.test(b.title) ? `Career break: ${b.title}` : b.title,
        org: b.org ?? "",
        dates: datesOf(b),
        bullets: wanted ? rank(b.outcomes, (o) => matchCount(o, wanted)) : b.outcomes,
        matches: blockMatches(b),
      })),
    });
  }

  const seen = new Map<string, string>();
  for (const b of shown)
    for (const x of b.skills) if (!seen.has(skillKey(x))) seen.set(skillKey(x), x);
  let skills = [...seen.entries()];
  if (wanted) skills = rank(skills, ([k]) => (wanted.has(k) ? 1 : 0));

  const s = input.settings;
  const doc: ResumeDoc = {
    name: input.name,
    headline: input.headline,
    contact: [s.email, s.phone, s.location, ...s.links].map((x) => x.trim()).filter(Boolean),
    summary: s.summary.trim(),
    sections,
    skills: skills.map(([, label]) => label),
    languages: s.languages.trim(),
    ...(input.tailoredFor ? { tailoredFor: input.tailoredFor } : {}),
  };

  if (!wanted) return { doc, report: null, matches: {} };
  const matches = Object.fromEntries(input.blocks.map((b) => [b.id, blockMatches(b)]));
  const onResume = new Set([
    ...seen.keys(),
    ...skillsInText(shown.flatMap((b) => [b.title, ...b.outcomes]).join("\n")),
  ]);
  const onProfile = new Set(
    input.blocks.flatMap((b) => [
      ...b.skills.map(skillKey),
      ...skillsInText([b.title, ...b.outcomes].join("\n")),
    ]),
  );
  const list = [...wanted];
  return {
    doc,
    matches,
    report: {
      covered: list.filter((k) => onResume.has(k)).map(skillLabel),
      hidden: list.filter((k) => !onResume.has(k) && onProfile.has(k)).map(skillLabel),
      missing: list.filter((k) => !onProfile.has(k)).map(skillLabel),
    },
  };
}

/** Plain text, for job sites that ask you to paste a resume or read PDFs badly. */
export function resumeToText(doc: ResumeDoc): string {
  const out: string[] = [doc.name.toUpperCase()];
  if (doc.headline) out.push(doc.headline);
  if (doc.contact.length) out.push(doc.contact.join(" | "));
  if (doc.summary) out.push("", "SUMMARY", doc.summary);
  for (const s of doc.sections) {
    out.push("", s.title.toUpperCase());
    for (const it of s.items) {
      const head = [it.title, it.org].filter(Boolean).join(", ");
      out.push(it.dates ? `${head} (${it.dates})` : head);
      for (const b of it.bullets) out.push(`- ${b}`);
    }
  }
  if (doc.skills.length) out.push("", "SKILLS", doc.skills.join(", "));
  if (doc.languages) out.push("", "LANGUAGES", doc.languages);
  return `${out.join("\n")}\n`;
}

/**
 * The standard PDF fonts only cover Western European characters. Swap common typographic ones for
 * plain equivalents and drop accents rather than fail on a name like "Zoë" or "Łukasz".
 */
export function pdfSafe(text: string): string {
  return text
    .replace(/[‘’‚′]/g, "'")
    .replace(/[“”„″]/g, '"')
    .replace(/[–—−]/g, "-")
    .replace(/…/g, "...")
    .replace(/[•●▪]/g, "-")
    .replace(/Ł/g, "L")
    .replace(/ł/g, "l")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^\x20-\x7e\xa0-\xff]/g, "");
}

function wrap(text: string, font: PDFFont, size: number, width: number): string[] {
  const lines: string[] = [];
  let line = "";
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const next = line ? `${line} ${word}` : word;
    if (font.widthOfTextAtSize(next, size) <= width || !line) line = next;
    else {
      lines.push(line);
      line = word;
    }
  }
  if (line) lines.push(line);
  return lines;
}

/** A one-column, real-text PDF on US Letter. Long resumes flow onto more pages. */
export async function resumePdf(doc: ResumeDoc): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.setTitle(pdfSafe(`${doc.name} resume`));
  pdf.setCreator("Samepath");
  pdf.setProducer("Samepath");
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const W = 612;
  const H = 792;
  const M = 54;
  const inner = W - 2 * M;
  const ink = rgb(0.11, 0.12, 0.11);
  const muted = rgb(0.36, 0.38, 0.36);
  const accent = rgb(0.2, 0.36, 0.27);
  let page: PDFPage = pdf.addPage([W, H]);
  let y = H - M;

  const room = (h: number) => {
    if (y - h < M) {
      page = pdf.addPage([W, H]);
      y = H - M;
    }
  };
  const text = (
    s: string,
    o: {
      font?: PDFFont;
      size?: number;
      color?: typeof ink;
      x?: number;
      width?: number;
      gap?: number;
    } = {},
  ) => {
    const font = o.font ?? regular;
    const size = o.size ?? 10;
    const x = o.x ?? M;
    const lead = size * 1.32;
    for (const line of wrap(pdfSafe(s), font, size, o.width ?? inner - (x - M))) {
      room(lead);
      y -= lead;
      page.drawText(line, { x, y: y + size * 0.25, size, font, color: o.color ?? ink });
    }
    y -= o.gap ?? 0;
  };

  text(doc.name, { font: bold, size: 20, gap: 2 });
  if (doc.headline) text(doc.headline, { size: 11, color: muted });
  if (doc.contact.length) text(doc.contact.join("  |  "), { size: 9, color: muted });

  const heading = (title: string) => {
    room(34);
    y -= 14;
    text(title.toUpperCase(), { font: bold, size: 9.5, color: accent });
    page.drawLine({
      start: { x: M, y: y - 1 },
      end: { x: W - M, y: y - 1 },
      thickness: 0.6,
      color: rgb(0.8, 0.82, 0.8),
    });
    y -= 5;
  };

  if (doc.summary) {
    heading("Summary");
    text(doc.summary);
  }
  for (const s of doc.sections) {
    heading(s.title);
    for (const it of s.items) {
      room(30);
      y -= 4;
      const dates = pdfSafe(it.dates);
      const dw = dates ? regular.widthOfTextAtSize(dates, 9.5) : 0;
      const top = y;
      text(it.title, { font: bold, size: 10.5, width: inner - dw - 12 });
      if (dates)
        page.drawText(dates, {
          x: W - M - dw,
          y: top - 10.5 * 1.32 + 10.5 * 0.25,
          size: 9.5,
          font: regular,
          color: muted,
        });
      if (it.org) text(it.org, { size: 10, color: muted });
      for (const b of it.bullets) {
        const lines = wrap(pdfSafe(b), regular, 10, inner - 14);
        room(lines.length * 13.2);
        page.drawText("-", { x: M + 3, y: y - 13.2 + 2.5, size: 10, font: regular, color: muted });
        text(b, { x: M + 14 });
      }
    }
  }
  if (doc.skills.length) {
    heading("Skills");
    text(doc.skills.join(", "));
  }
  if (doc.languages) {
    heading("Languages");
    text(doc.languages);
  }
  return pdf.save();
}

/** A safe file name: "Ada Lovelace" to "Ada-Lovelace-resume.pdf". */
export function resumeFileName(doc: ResumeDoc, ext: "pdf" | "txt"): string {
  const base =
    pdfSafe(doc.name)
      .replace(/[^A-Za-z0-9]+/g, "-")
      .replace(/^-|-$/g, "") || "resume";
  const company = doc.tailoredFor
    ? `-${pdfSafe(doc.tailoredFor.company)
        .replace(/[^A-Za-z0-9]+/g, "-")
        .replace(/^-|-$/g, "")}`
    : "";
  return `${base}-resume${company}.${ext}`;
}

const line = (max: number) => z.string().trim().max(max).default("");

export const ResumeSettingsInput = z.object({
  name: line(80),
  summary: line(800),
  email: line(120),
  phone: line(40),
  location: line(80),
  languages: line(200),
  links: z
    .union([z.string(), z.array(z.string())])
    .transform((v) => (Array.isArray(v) ? v : v.split(/\n/)))
    .transform((v) => [...new Set(v.map((s) => s.trim()).filter(Boolean))])
    .pipe(
      z.array(z.string().max(200, "Keep each link under 200 characters")).max(4, "Up to 4 links"),
    )
    .default([]),
  hiddenBlockIds: z.array(z.uuid()).max(200).default([]),
});
export type ResumeSettingsInput = z.input<typeof ResumeSettingsInput>;

export async function getResumeSettings(db: Db, userId: string): Promise<ResumeSettings> {
  const [row] = await db.select().from(resumeSettings).where(eq(resumeSettings.userId, userId));
  if (!row) return { ...EMPTY_RESUME_SETTINGS };
  return {
    name: row.name,
    summary: row.summary,
    email: row.email,
    phone: row.phone,
    location: row.location,
    languages: row.languages,
    links: row.links,
    hiddenBlockIds: row.hiddenBlockIds,
  };
}

export async function saveResumeSettings(
  db: Db,
  userId: string,
  input: ResumeSettingsInput,
): Promise<void> {
  const v = ResumeSettingsInput.parse(input);
  await db
    .insert(resumeSettings)
    .values({ userId, ...v })
    .onConflictDoUpdate({ target: resumeSettings.userId, set: { ...v, updatedAt: new Date() } });
}

/** Fill only the empty summary and contact fields, e.g. from an imported resume. */
export async function fillResumeSettings(
  db: Db,
  userId: string,
  found: Partial<Omit<ResumeSettings, "hiddenBlockIds">>,
): Promise<void> {
  const now = await getResumeSettings(db, userId);
  await saveResumeSettings(db, userId, {
    ...now,
    name: now.name || found.name || "",
    summary: now.summary || found.summary || "",
    email: now.email || found.email || "",
    phone: now.phone || found.phone || "",
    location: now.location || found.location || "",
    languages: now.languages || found.languages || "",
    links: now.links.length ? now.links : (found.links ?? []).slice(0, 4),
  });
}

/** The name at the top when the resume doesn't set one: the card's display name, else the account name. */
export async function resumeName(db: Db, userId: string): Promise<string> {
  const [row] = await db
    .select({ display: profiles.displayName, name: users.name })
    .from(users)
    .leftJoin(profiles, eq(profiles.userId, users.id))
    .where(eq(users.id, userId));
  return row?.display?.trim() || row?.name?.trim() || "Your name";
}

/** Remember the resume downloaded for a job, replacing an earlier one. */
export async function saveTailoredResume(
  db: Db,
  userId: string,
  jobId: string,
  doc: ResumeDoc,
  hiddenBlockIds: string[],
): Promise<void> {
  const values = { snapshot: doc, hiddenBlockIds, downloadedAt: new Date() };
  await db
    .insert(tailoredResumes)
    .values({ userId, jobId, ...values })
    .onConflictDoUpdate({ target: [tailoredResumes.userId, tailoredResumes.jobId], set: values });
}

export async function getTailoredResume(
  db: Db,
  userId: string,
  jobId: string,
): Promise<{ doc: ResumeDoc; hiddenBlockIds: string[]; downloadedAt: Date } | null> {
  if (!/^[0-9a-f-]{36}$/i.test(jobId)) return null;
  const [row] = await db
    .select()
    .from(tailoredResumes)
    .where(and(eq(tailoredResumes.userId, userId), eq(tailoredResumes.jobId, jobId)));
  return row
    ? {
        doc: row.snapshot as ResumeDoc,
        hiddenBlockIds: row.hiddenBlockIds,
        downloadedAt: row.downloadedAt,
      }
    : null;
}

/** Which of these jobs have a saved resume, with when it was downloaded. */
export async function tailoredResumeDates(
  db: Db,
  userId: string,
  jobIds: string[],
): Promise<Map<string, Date>> {
  if (!jobIds.length) return new Map();
  const rows = await db
    .select({ jobId: tailoredResumes.jobId, at: tailoredResumes.downloadedAt })
    .from(tailoredResumes)
    .where(and(eq(tailoredResumes.userId, userId), inArray(tailoredResumes.jobId, jobIds)));
  return new Map(rows.map((r) => [r.jobId, r.at]));
}
