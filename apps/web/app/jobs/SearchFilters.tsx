import { Button, Input } from "@samepath/ui";
import { INDUSTRY_LABEL, JOB_CATEGORY_LABEL } from "@samepath/core";
import {
  CATEGORY_OPTIONS,
  INDUSTRY_OPTIONS,
  REMOTE_LABEL,
  REMOTE_OPTIONS,
  SALARY_FLOORS,
  SENIORITY_LABEL,
  SENIORITY_OPTIONS,
  type SearchFacets,
  type SearchParams,
} from "@samepath/search";
import { skillLabel } from "@samepath/members";
import type { ReactNode } from "react";
import { FilterAutoSubmit } from "./FilterAutoSubmit";

const POSTED = [
  { value: "", label: "Any time" },
  { value: "1", label: "Past 24 hours" },
  { value: "7", label: "Past week" },
  { value: "30", label: "Past month" },
];
const k = (n: number) => `$${String(Math.round(n / 1000))}K+`;

/** "Remote, 12 jobs" to a screen reader; "Remote  12" on screen. */
function Count({ n }: { n: number | undefined }) {
  if (n === undefined) return null;
  return (
    <span className="pill-count sw-numeric">
      <span className="sw-visually-hidden">, </span>
      {n.toLocaleString("en-US")}
      <span className="sw-visually-hidden"> {n === 1 ? "job" : "jobs"}</span>
    </span>
  );
}

function Option({
  type,
  name,
  value,
  label,
  count,
  checked,
}: {
  type: "checkbox" | "radio";
  name: string;
  value: string;
  label: string;
  count?: number | undefined;
  checked: boolean;
}) {
  return (
    <label className="pill-option" data-empty={count === 0 && !checked ? "" : undefined}>
      <input type={type} name={name} value={value} defaultChecked={checked} />
      <span className="pill-option-label">{label}</span>
      <Count n={count} />
    </label>
  );
}

/**
 * One filter as a pill that opens a small panel (a sheet on phones). A <details>, so it opens
 * without JavaScript; the shared name keeps only one open at a time.
 */
function Pill({
  label,
  value,
  children,
}: {
  label: string;
  /** What's picked, shown on the pill; empty when nothing is. */
  value: string;
  children: ReactNode;
}) {
  return (
    <details className="pill" name="search-filter" data-active={value ? "" : undefined}>
      <summary className="pill-summary">
        <span>{value || label}</span>
        {value ? <span className="sw-visually-hidden"> ({label})</span> : null}
        <svg viewBox="0 0 12 12" width="10" height="10" aria-hidden="true" className="pill-caret">
          <path d="M2 4l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.6" />
        </svg>
      </summary>
      <fieldset className="pill-panel">
        <legend className="pill-legend">{label}</legend>
        <div className="pill-options">{children}</div>
        <Button type="submit" variant="secondary" size="sm" className="pill-apply">
          Show results
        </Button>
      </fieldset>
    </details>
  );
}

const summarize = (labels: string[]) =>
  labels.length === 0
    ? ""
    : labels.length === 1
      ? labels[0]!
      : `${labels[0]!} +${String(labels.length - 1)}`;

/**
 * The search box and a row of filter pills, each option with how many jobs it would show (the
 * way the big job sites do it). A plain GET form: it works without JavaScript, and the URL is the
 * search state. With JavaScript, picking an option applies it straight away.
 */
export function SearchFilters({
  params,
  facets,
  signedIn = false,
}: {
  params: SearchParams;
  facets: SearchFacets;
  /** "Hide jobs I track" only means something to a signed-in person. */
  signedIn?: boolean;
}) {
  const posted = POSTED.find((p) => p.value === (params.posted ?? ""));
  const payValue = [
    params.salary ? k(params.salary) : "",
    params.paid ? "Lists pay" : "",
    params.hourly ? "Hourly" : "",
  ]
    .filter(Boolean)
    .join(", ");
  return (
    <form
      id="search-form"
      className="filters"
      action="/jobs"
      method="get"
      role="search"
      aria-label="Search and filter jobs"
    >
      <div className="filters-query">
        <Input
          name="q"
          label="Role or skill"
          defaultValue={params.q}
          placeholder="e.g. nurse, warehouse, remote data engineer"
          autoComplete="off"
          data-slash-search="page"
          aria-keyshortcuts="/"
        />
        <Input
          name="l"
          label="Location"
          defaultValue={params.l}
          placeholder="City or remote"
          autoComplete="off"
        />
        <Button type="submit" variant="primary" className="filters-submit">
          Update results
        </Button>
      </div>
      <div className="pill-row" aria-label="Filters" role="group">
        <Pill label="Skills" value={summarize(params.skills?.map(skillLabel) ?? [])}>
          <Input
            name="skills"
            label="Skills, separated by commas"
            defaultValue={params.skills?.map(skillLabel).join(", ") ?? ""}
            placeholder="e.g. Python, Kubernetes"
            autoComplete="off"
          />
        </Pill>
        <Pill label="Field" value={summarize(params.category.map((c) => JOB_CATEGORY_LABEL[c]))}>
          {CATEGORY_OPTIONS.map((c) => (
            <Option
              key={c}
              type="checkbox"
              name="category"
              value={c}
              label={JOB_CATEGORY_LABEL[c]}
              count={facets.category[c] ?? 0}
              checked={params.category.includes(c)}
            />
          ))}
        </Pill>
        <Pill
          label="Work arrangement"
          value={summarize(params.remote.map((r) => REMOTE_LABEL[r] ?? r))}
        >
          {REMOTE_OPTIONS.map((r) => (
            <Option
              key={r}
              type="checkbox"
              name="remote"
              value={r}
              label={REMOTE_LABEL[r] ?? r}
              count={facets.remote[r] ?? 0}
              checked={params.remote.includes(r)}
            />
          ))}
        </Pill>
        <Pill label="Level" value={summarize(params.seniority.map((s) => SENIORITY_LABEL[s] ?? s))}>
          {SENIORITY_OPTIONS.map((s) => (
            <Option
              key={s}
              type="checkbox"
              name="seniority"
              value={s}
              label={SENIORITY_LABEL[s] ?? s}
              count={facets.seniority[s] ?? 0}
              checked={params.seniority.includes(s)}
            />
          ))}
        </Pill>
        <Pill label="Industry" value={summarize(params.industry.map((i) => INDUSTRY_LABEL[i]))}>
          {INDUSTRY_OPTIONS.map((i) => (
            <Option
              key={i}
              type="checkbox"
              name="industry"
              value={i}
              label={INDUSTRY_LABEL[i]}
              count={facets.industry[i] ?? 0}
              checked={params.industry.includes(i)}
            />
          ))}
        </Pill>
        <Pill label="Date posted" value={params.posted ? (posted?.label ?? "") : ""}>
          {POSTED.map((p) => (
            <Option
              key={p.value}
              type="radio"
              name="posted"
              value={p.value}
              label={p.label}
              count={p.value ? (facets.posted[p.value] ?? 0) : undefined}
              checked={(params.posted ?? "") === p.value}
            />
          ))}
        </Pill>
        <Pill label="Pay" value={payValue}>
          <Option type="radio" name="salary" value="" label="Any pay" checked={!params.salary} />
          {SALARY_FLOORS.map((f) => (
            <Option
              key={f}
              type="radio"
              name="salary"
              value={String(f)}
              label={`${k(f)} a year`}
              count={facets.salary[String(f)] ?? 0}
              checked={params.salary === f}
            />
          ))}
          <hr className="pill-rule" />
          <Option
            type="checkbox"
            name="paid"
            value="1"
            label="Only jobs that list pay"
            count={facets.paid}
            checked={params.paid}
          />
          <Option
            type="checkbox"
            name="hourly"
            value="1"
            label="Paid by the hour"
            count={facets.hourly}
            checked={params.hourly}
          />
        </Pill>
        {/* A one-tap filter, so it's a toggle rather than a panel. */}
        <label className="pill pill-toggle" data-active={params.visa ? "" : undefined}>
          <input type="checkbox" name="visa" value="1" defaultChecked={params.visa} />
          <span>Sponsors visas</span>
          <Count n={facets.visa} />
        </label>
        {signedIn ? (
          <label className="pill pill-toggle" data-active={params.untracked ? "" : undefined}>
            <input type="checkbox" name="untracked" value="1" defaultChecked={params.untracked} />
            <span>Hide jobs I track</span>
          </label>
        ) : null}
      </div>
      {params.company ? <input type="hidden" name="company" value={params.company} /> : null}
      {params.exact ? <input type="hidden" name="exact" value="1" /> : null}
      {params.sort ? <input type="hidden" name="sort" value={params.sort} /> : null}
      <FilterAutoSubmit />
    </form>
  );
}
