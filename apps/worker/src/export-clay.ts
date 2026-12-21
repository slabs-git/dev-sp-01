/**
 * `export-clay`: one CSV row per company with enough open roles to be worth a sales conversation,
 * built only from Samepath's own listings. The file seeds a Clay table (see the outreach plan):
 * Clay adds firmographics and contacts, so nothing here names a person. It sends nothing.
 *
 * member_matches counts only members who turned on "visible to recruiters", and only as a number.
 */
import { sql } from "drizzle-orm";
import type { Db } from "@samepath/db";
import { jobSkillsOf } from "@samepath/employers";
import { skillKey, skillLabel } from "@samepath/members";

export const CLAY_COLUMNS = [
  "company",
  "domain",
  "industry",
  "size_band",
  "stage",
  "last_round_usd_m",
  "last_round_on",
  "open_roles",
  "new_roles_30d",
  "oldest_open_days",
  "reposted_roles",
  "top_skills",
  "rare_skills",
  "member_matches",
  "samepath_url",
] as const;

export type ClayRow = Record<(typeof CLAY_COLUMNS)[number], string | number | null>;

export interface ClayOptions {
  /** Companies with fewer open roles are left out. Default 3. */
  minRoles?: number;
  now?: Date;
  siteUrl?: string | undefined;
}

/** A skill counts as rare when fewer than this share of all open roles ask for it. */
const RARE_SHARE = 0.02;
const TOP_SKILLS = 5;
const RARE_SKILLS = 3;
/** A member matches when they have this many of the company's top skills (or all, if fewer). */
const MATCH_SKILLS = 3;

const LISTED = sql`j.hidden_at is null and (j.review_status is null or j.review_status = 'approved')`;

export async function clayRows(db: Db, opts: ClayOptions = {}): Promise<ClayRow[]> {
  const minRoles = opts.minRoles ?? 3;
  const now = (opts.now ?? new Date()).toISOString();
  const site = (opts.siteUrl ?? "https://samepath.io").replace(/\/$/, "");

  const companies = await db.execute<{
    id: string;
    name: string;
    domain: string;
    industry: string | null;
    size_band: string | null;
    stage: string | null;
    last_round_usd_m: number | null;
    last_round_on: string | null;
    open_roles: number;
    new_roles_30d: number;
    oldest_open_days: number;
    reposted_roles: number;
  }>(sql`
    select c.id, c.name, c.domain, c.industry, c.size_band, c.stage, c.last_round_usd_m,
      c.last_round_on::text as last_round_on,
      count(*)::int as open_roles,
      count(*) filter (where j.first_seen_at > ${now}::timestamptz - interval '30 days')::int as new_roles_30d,
      floor(extract(epoch from ${now}::timestamptz - min(coalesce(j.posted_at, j.first_seen_at))) / 86400)::int as oldest_open_days,
      count(*) filter (where exists (
        select 1 from jobs p where p.company_id = j.company_id and p.normalized_title = j.normalized_title
          and p.id <> j.id and p.closed_at is not null and p.closed_at > ${now}::timestamptz - interval '90 days'
      ))::int as reposted_roles
    from jobs j join companies c on c.id = j.company_id
    where j.closed_at is null and ${LISTED}
    group by c.id
    having count(*) >= ${minRoles}
    order by count(*) desc, c.name
  `);
  if (companies.length === 0) return [];

  // Skills are read from each listing the same way the employer screens read them (jobSkillsOf),
  // so the export agrees with what a recruiter will see on Samepath.
  const open = await db.execute<{
    company_id: string;
    title: string;
    description_text: string;
    must_have_skills: string[];
  }>(sql`
    select j.company_id, j.title, j.description_text, j.must_have_skills
    from jobs j where j.closed_at is null and ${LISTED}
  `);
  const wanted = new Set(companies.map((c) => c.id));
  const siteWide = new Map<string, number>();
  const byCompany = new Map<string, Map<string, number>>();
  for (const j of open) {
    const keys = jobSkillsOf({
      title: j.title,
      descriptionText: j.description_text,
      mustHaveSkills: j.must_have_skills,
    });
    for (const k of keys) siteWide.set(k, (siteWide.get(k) ?? 0) + 1);
    if (!wanted.has(j.company_id)) continue;
    const counts = byCompany.get(j.company_id) ?? new Map<string, number>();
    for (const k of keys) counts.set(k, (counts.get(k) ?? 0) + 1);
    byCompany.set(j.company_id, counts);
  }

  const memberRows = await db.execute<{ user_id: string; skill: string }>(sql`
    select distinct p.user_id, s.canonical_name as skill
    from profiles p
    join users u on u.id = p.user_id and u.deleted_at is null
    join profile_blocks b on b.profile_id = p.user_id
    join block_skills bs on bs.block_id = b.id
    join skills s on s.id = bs.skill_id
    where p.visible_to_recruiters
  `);
  const memberSkills = new Map<string, Set<string>>();
  for (const m of memberRows) {
    const set = memberSkills.get(m.user_id) ?? new Set<string>();
    set.add(skillKey(m.skill));
    memberSkills.set(m.user_id, set);
  }
  const members = [...memberSkills.values()];

  return companies.map((c) => {
    const ranked = [...(byCompany.get(c.id) ?? new Map<string, number>())].sort(
      (a, b) => b[1] - a[1] || a[0].localeCompare(b[0]),
    );
    const top = ranked.slice(0, TOP_SKILLS).map(([k]) => k);
    const rare = ranked
      .filter(([k]) => (siteWide.get(k) ?? 0) / open.length < RARE_SHARE)
      .slice(0, RARE_SKILLS)
      .map(([k]) => k);
    const need = Math.min(MATCH_SKILLS, top.length);
    const matches =
      need === 0 ? 0 : members.filter((m) => top.filter((k) => m.has(k)).length >= need).length;
    return {
      company: c.name,
      domain: c.domain,
      industry: c.industry,
      size_band: c.size_band,
      stage: c.stage,
      last_round_usd_m: c.last_round_usd_m,
      last_round_on: c.last_round_on,
      open_roles: c.open_roles,
      new_roles_30d: c.new_roles_30d,
      oldest_open_days: c.oldest_open_days,
      reposted_roles: c.reposted_roles,
      top_skills: top.map(skillLabel).join("; "),
      rare_skills: rare.map(skillLabel).join("; "),
      member_matches: matches,
      samepath_url: `${site}/companies/${encodeURIComponent(c.domain)}`,
    };
  });
}

/**
 * RFC 4180 CSV. Cells that a spreadsheet would read as a formula (=, +, -, @, tab, CR) get a
 * leading apostrophe, because company names and skills come from other people's job boards.
 */
export function toCsv(rows: ClayRow[]): string {
  const cell = (v: string | number | null) => {
    if (v === null) return "";
    let s = String(v);
    if (typeof v === "string" && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = [CLAY_COLUMNS.join(",")];
  for (const r of rows) lines.push(CLAY_COLUMNS.map((k) => cell(r[k])).join(","));
  return lines.join("\r\n") + "\r\n";
}
