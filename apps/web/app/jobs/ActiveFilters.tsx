import Link from "next/link";
import { INDUSTRY_LABEL, JOB_CATEGORY_LABEL } from "@samepath/core";
import { REMOTE_LABEL, SENIORITY_LABEL, toQueryString, type SearchParams } from "@samepath/search";

const POSTED_LABEL: Record<string, string> = {
  "1": "Past 24 hours",
  "7": "Past week",
  "30": "Past month",
};

type Chip = { key: string; label: string; without: Partial<SearchParams> };

/** Every criterion in the search as a chip; each chip is a link to the same search without it. */
export function activeChips(p: SearchParams): Chip[] {
  const chips: Chip[] = [];
  if (p.q) chips.push({ key: "q", label: `“${p.q}”`, without: { q: "" } });
  if (p.l) chips.push({ key: "l", label: p.l, without: { l: "" } });
  for (const k of p.skills ?? [])
    chips.push({
      key: `skill-${k}`,
      label: k,
      without: { skills: p.skills?.filter((x) => x !== k) },
    });
  for (const r of p.remote)
    chips.push({
      key: `remote-${r}`,
      label: REMOTE_LABEL[r] ?? r,
      without: { remote: p.remote.filter((x) => x !== r) },
    });
  for (const c of p.category)
    chips.push({
      key: `category-${c}`,
      label: JOB_CATEGORY_LABEL[c],
      without: { category: p.category.filter((x) => x !== c) },
    });
  for (const i of p.industry)
    chips.push({
      key: `industry-${i}`,
      label: INDUSTRY_LABEL[i],
      without: { industry: p.industry.filter((x) => x !== i) },
    });
  for (const s of p.seniority)
    chips.push({
      key: `seniority-${s}`,
      label: SENIORITY_LABEL[s] ?? s,
      without: { seniority: p.seniority.filter((x) => x !== s) },
    });
  if (p.salary)
    chips.push({
      key: "salary",
      label: `$${Math.round(p.salary / 1000)}K+`,
      without: { salary: undefined },
    });
  if (p.paid) chips.push({ key: "paid", label: "Lists pay", without: { paid: false } });
  if (p.hourly) chips.push({ key: "hourly", label: "Hourly", without: { hourly: false } });
  if (p.visa) chips.push({ key: "visa", label: "Sponsors visas", without: { visa: false } });
  if (p.untracked && p.trackedBy)
    chips.push({ key: "untracked", label: "Hiding jobs you track", without: { untracked: false } });
  if (p.posted)
    chips.push({
      key: "posted",
      label: POSTED_LABEL[p.posted] ?? p.posted,
      without: { posted: undefined },
    });
  if (p.company) chips.push({ key: "company", label: p.company, without: { company: "" } });
  return chips;
}

/** Plain links, so it works without JavaScript like the rest of search. */
export function ActiveFilters({ params, chips }: { params: SearchParams; chips: Chip[] }) {
  return (
    <ul className="active-filters" aria-label="Your search">
      {chips.map((c) => (
        <li key={c.key}>
          <Link
            className="filter-chip"
            href={`/jobs${toQueryString({ ...params, ...c.without, page: 1 })}`}
            aria-label={`Remove ${c.label.replace(/[“”]/g, "")}`}
            prefetch={false}
          >
            <span>{c.label}</span>
            <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true">
              <path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" strokeWidth="1.75" fill="none" />
            </svg>
          </Link>
        </li>
      ))}
      {chips.length > 1 ? (
        <li>
          <Link className="filter-chip-clear" href="/jobs" prefetch={false}>
            Clear all
          </Link>
        </li>
      ) : null}
    </ul>
  );
}
