"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { moveCandidateAction } from "../actions";
import {
  APPLICANT_SHORTCUTS,
  ShortcutsButton,
  ShortcutsHelp,
} from "../../_components/ShortcutsHelp";

type Level = "stated" | "shown" | "backed";

export interface ApplicantRow {
  key: string;
  userId: string;
  jobId: string;
  job: string;
  name: string;
  initials: string;
  headline: string;
  hidden: boolean;
  stage: string;
  next: string | null;
  source: "applied" | "sourced";
  days: number;
  stale: boolean;
  reply: boolean;
  added: number;
  /** Share of the role's must-haves they have, 0–100. */
  score: number;
  wanted: number;
  skills: { label: string; level: Level }[];
  missing: string[];
  proven: number;
  backed: number;
}

type SortKey = "fit" | "waiting" | "newest" | "name" | "stage";
const SORTS: { id: SortKey; label: string }[] = [
  { id: "fit", label: "Best fit" },
  { id: "waiting", label: "Waiting longest" },
  { id: "newest", label: "Newest" },
  { id: "stage", label: "Furthest along" },
  { id: "name", label: "Name" },
];
const FIT = [
  { id: "all", label: "Every must-have" },
  { id: "one", label: "One skill away" },
  { id: "proof", label: "Has proof" },
] as const;
const FLAGS = [
  { id: "waiting", label: "Waiting on you" },
  { id: "reply", label: "Wrote to you" },
  { id: "applied", label: "Applied" },
  { id: "sourced", label: "Sourced" },
] as const;
type FitId = (typeof FIT)[number]["id"];
type FlagId = (typeof FLAGS)[number]["id"];

interface Filters {
  q: string;
  stages: Set<string>;
  roles: Set<string>;
  fit: Set<FitId>;
  flags: Set<FlagId>;
}

const ROW_DESKTOP = 60;
const ROW_PHONE = 84;
const OVERSCAN = 8;

const fitOk = (r: ApplicantRow, f: FitId) =>
  f === "all"
    ? r.wanted > 0 && r.missing.length === 0
    : f === "one"
      ? r.wanted >= 2 && r.missing.length === 1
      : r.proven > 0;
const flagOk = (r: ApplicantRow, f: FlagId) =>
  f === "waiting"
    ? r.stale
    : f === "reply"
      ? r.reply
      : f === "applied"
        ? r.source === "applied"
        : r.source === "sourced";

/** Everything that decides whether a row shows, with one group left out (for that group's counts). */
function passes(r: ApplicantRow, f: Filters, skip?: keyof Filters) {
  if (skip !== "stages" && f.stages.size && !f.stages.has(r.stage)) return false;
  if (skip !== "roles" && f.roles.size && !f.roles.has(r.jobId)) return false;
  if (skip !== "fit" && f.fit.size && ![...f.fit].every((x) => fitOk(r, x))) return false;
  if (skip !== "flags" && f.flags.size && ![...f.flags].every((x) => flagOk(r, x))) return false;
  return true;
}

const toggle = <T,>(set: Set<T>, v: T) => {
  const next = new Set(set);
  if (next.has(v)) next.delete(v);
  else next.add(v);
  return next;
};

export type ApplicantsQuery = Record<string, string | undefined>;

function fromQuery(p: URLSearchParams): Filters & { sort: SortKey; sel: string | null } {
  const list = (k: string) => new Set((p.get(k) ?? "").split(",").filter(Boolean));
  const sort = SORTS.some((s) => s.id === p.get("sort")) ? (p.get("sort") as SortKey) : "fit";
  return {
    q: p.get("q") ?? "",
    stages: list("stage"),
    roles: list("role"),
    fit: list("fit") as Set<FitId>,
    flags: list("flag") as Set<FlagId>,
    sort,
    sel: p.get("sel"),
  };
}

export function ApplicantsView({
  rows,
  roles,
  stages,
  companyId,
  manages,
  query,
}: {
  query: ApplicantsQuery;
  rows: ApplicantRow[];
  roles: { id: string; title: string }[];
  stages: { id: string; label: string }[];
  companyId: string;
  manages: boolean;
}) {
  // Start from the address the server rendered, so the first paint and hydration agree.
  const [start] = useState(() => {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries(query)) if (v) p.set(k, v);
    return fromQuery(p);
  });
  const [filters, setFilters] = useState<Filters>({
    q: start.q,
    stages: start.stages,
    roles: start.roles,
    fit: start.fit,
    flags: start.flags,
  });
  const [sort, setSort] = useState<SortKey>(start.sort);
  const [sel, setSel] = useState<string | null>(start.sel);
  const [top, setTop] = useState(0);
  const [height, setHeight] = useState(600);
  const [rowH, setRowH] = useState(ROW_DESKTOP);
  const scroller = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const frame = useRef(0);

  const stageLabel = useMemo(() => new Map(stages.map((s) => [s.id, s.label])), [stages]);
  const stageOrder = useMemo(() => new Map(stages.map((s, i) => [s.id, i])), [stages]);
  // One lower-case string per row, built once, so typing only does `includes`.
  const haystack = useMemo(
    () =>
      new Map(
        rows.map((r) => [
          r.key,
          [r.name, r.headline, r.job, ...r.skills.map((s) => s.label)].join(" ").toLowerCase(),
        ]),
      ),
    [rows],
  );

  const text = filters.q.trim().toLowerCase();
  const textOk = useCallback(
    (r: ApplicantRow) => !text || (haystack.get(r.key) ?? "").includes(text),
    [haystack, text],
  );

  const shown = useMemo(() => {
    const out = rows.filter((r) => textOk(r) && passes(r, filters));
    const by: Record<SortKey, (a: ApplicantRow, b: ApplicantRow) => number> = {
      fit: (a, b) => b.score - a.score || b.proven - a.proven || b.backed - a.backed,
      waiting: (a, b) => Number(b.reply) - Number(a.reply) || b.days - a.days,
      newest: (a, b) => b.added - a.added,
      stage: (a, b) => (stageOrder.get(b.stage) ?? 0) - (stageOrder.get(a.stage) ?? 0),
      name: () => 0,
    };
    return out.sort((a, b) => by[sort](a, b) || a.name.localeCompare(b.name));
  }, [rows, filters, sort, textOk, stageOrder]);

  // Live counts for every option, each counted with the other groups' filters applied.
  const counts = useMemo(() => {
    const c = {
      stages: new Map<string, number>(),
      roles: new Map<string, number>(),
      fit: new Map<string, number>(),
      flags: new Map<string, number>(),
    };
    for (const r of rows) {
      if (!textOk(r)) continue;
      if (passes(r, filters, "stages")) c.stages.set(r.stage, (c.stages.get(r.stage) ?? 0) + 1);
      if (passes(r, filters, "roles")) c.roles.set(r.jobId, (c.roles.get(r.jobId) ?? 0) + 1);
      if (passes(r, filters, "fit"))
        for (const f of FIT) if (fitOk(r, f.id)) c.fit.set(f.id, (c.fit.get(f.id) ?? 0) + 1);
      if (passes(r, filters, "flags"))
        for (const f of FLAGS) if (flagOk(r, f.id)) c.flags.set(f.id, (c.flags.get(f.id) ?? 0) + 1);
    }
    return c;
  }, [rows, filters, textOk]);

  // The view as query parameters: kept in the address, so a filtered view can be bookmarked or
  // shared, and carried through a stage move so the page comes back the same.
  const qs = useMemo(() => {
    const p = new URLSearchParams();
    const set = (k: string, v: string) => (v ? p.set(k, v) : undefined);
    set("q", filters.q);
    set("stage", [...filters.stages].join(","));
    set("role", [...filters.roles].join(","));
    set("fit", [...filters.fit].join(","));
    set("flag", [...filters.flags].join(","));
    set("sort", sort === "fit" ? "" : sort);
    set("sel", sel ?? "");
    return p.toString();
  }, [filters, sort, sel]);
  useEffect(() => {
    const p = new URLSearchParams(window.location.search);
    const company = p.get("company");
    const next = new URLSearchParams(qs);
    if (company) next.set("company", company);
    window.history.replaceState(null, "", `${window.location.pathname}?${next.toString()}`);
  }, [qs]);

  // Row height follows the layout: one line on wide screens, stacked on phones. The observer
  // also fires once on start.
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const ro = new ResizeObserver(() => {
      setRowH(window.matchMedia("(min-width: 760px)").matches ? ROW_DESKTOP : ROW_PHONE);
      setHeight(el.clientHeight);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Scrolling only updates on animation frames, and only the rows in view (plus a few) are drawn.
  const onScroll = () => {
    if (frame.current) return;
    frame.current = requestAnimationFrame(() => {
      frame.current = 0;
      if (scroller.current) setTop(scroller.current.scrollTop);
    });
  };
  useEffect(() => () => cancelAnimationFrame(frame.current), []);
  // A new filter or sort starts from the top; the scroll event brings `top` along.
  useEffect(() => {
    scroller.current?.scrollTo({ top: 0 });
  }, [filters, sort]);

  const first = Math.max(0, Math.floor(top / rowH) - OVERSCAN);
  const last = Math.min(shown.length, Math.ceil((top + height) / rowH) + OVERSCAN);
  const visible = shown.slice(first, last);
  const picked = rows.find((r) => r.key === sel) ?? null;
  const pickedIndex = picked ? shown.findIndex((r) => r.key === picked.key) : -1;

  const pickAt = (i: number) => {
    const r = shown[i];
    if (!r) return;
    setSel(r.key);
    const el = scroller.current;
    if (!el) return;
    const y = i * rowH;
    if (y < el.scrollTop) el.scrollTop = y;
    else if (y + rowH > el.scrollTop + el.clientHeight) el.scrollTop = y + rowH - el.clientHeight;
    // Focus follows once the row is drawn (it may only now scroll into the drawn window).
    requestAnimationFrame(() =>
      requestAnimationFrame(() =>
        el.querySelector<HTMLButtonElement>(`.ap-row[data-key="${CSS.escape(r.key)}"]`)?.focus(),
      ),
    );
  };
  const listIndex = (e: KeyboardEvent<HTMLButtonElement>) =>
    shown.findIndex((r) => r.key === e.currentTarget.dataset.key);
  const onKey = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (e.key === "ArrowDown" || e.key === "j") {
      e.preventDefault();
      pickAt(Math.min(shown.length - 1, pickedIndex < 0 ? listIndex(e) + 1 : pickedIndex + 1));
    } else if (e.key === "ArrowUp" || e.key === "k") {
      e.preventDefault();
      pickAt(Math.max(0, (pickedIndex < 0 ? listIndex(e) : pickedIndex) - 1));
    } else if (e.key === "Escape") setSel(null);
  };
  useEffect(() => {
    const slash = (e: globalThis.KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (e.key !== "/" || t?.closest("input, textarea, select")) return;
      e.preventDefault();
      search.current?.focus();
    };
    window.addEventListener("keydown", slash);
    return () => window.removeEventListener("keydown", slash);
  }, []);

  const any =
    filters.q ||
    filters.stages.size ||
    filters.roles.size ||
    filters.fit.size ||
    filters.flags.size;
  const clear = () =>
    setFilters({ q: "", stages: new Set(), roles: new Set(), fit: new Set(), flags: new Set() });

  if (!rows.length)
    return (
      <div className="empty-panel">
        <p className="sw-h3">No applicants yet</p>
        <p className="sw-muted">
          When people apply to your roles, or you add someone from Find people, they show up here.
        </p>
      </div>
    );

  return (
    <div className="ap" data-picked={picked ? "" : undefined}>
      <ShortcutsHelp shortcuts={APPLICANT_SHORTCUTS} />
      <div className="ap-tools">
        <div className="ap-field ap-search">
          <label htmlFor="ap-q" className="sw-label">
            Search
          </label>
          <input
            id="ap-q"
            ref={search}
            className="sw-input"
            type="search"
            value={filters.q}
            onChange={(e) => setFilters((f) => ({ ...f, q: e.target.value }))}
            placeholder="Name, skill or role  ( / )"
            autoComplete="off"
          />
        </div>
        <div className="ap-field">
          <label htmlFor="ap-sort" className="sw-label">
            Sort by
          </label>
          <select
            id="ap-sort"
            className="sw-input"
            value={sort}
            onChange={(e) => setSort(e.target.value as SortKey)}
          >
            {SORTS.map((s) => (
              <option key={s.id} value={s.id}>
                {s.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="ap-facets">
        <Facet
          title="Stage"
          options={stages
            .filter((s) => rows.some((r) => r.stage === s.id))
            .map((s) => ({ id: s.id, label: s.label, n: counts.stages.get(s.id) ?? 0 }))}
          on={filters.stages}
          stage
          onToggle={(id) => setFilters((f) => ({ ...f, stages: toggle(f.stages, id) }))}
        />
        {roles.length > 1 ? (
          <Facet
            title="Role"
            options={roles.map((r) => ({
              id: r.id,
              label: r.title,
              n: counts.roles.get(r.id) ?? 0,
            }))}
            on={filters.roles}
            onToggle={(id) => setFilters((f) => ({ ...f, roles: toggle(f.roles, id) }))}
          />
        ) : null}
        <Facet
          title="Skills"
          options={FIT.map((x) => ({ id: x.id, label: x.label, n: counts.fit.get(x.id) ?? 0 }))}
          on={filters.fit}
          onToggle={(id) => setFilters((f) => ({ ...f, fit: toggle(f.fit, id as FitId) }))}
        />
        <Facet
          title="Show"
          options={FLAGS.map((x) => ({ id: x.id, label: x.label, n: counts.flags.get(x.id) ?? 0 }))}
          on={filters.flags}
          onToggle={(id) => setFilters((f) => ({ ...f, flags: toggle(f.flags, id as FlagId) }))}
        />
      </div>

      <p className="ap-count" role="status" aria-live="polite">
        <strong className="sw-numeric">{shown.length}</strong> of {rows.length}{" "}
        {rows.length === 1 ? "person" : "people"}
        {any ? (
          <button type="button" className="ap-clear" onClick={clear}>
            Clear filters
          </button>
        ) : null}
      </p>

      <div className="ap-main">
        <div className="ap-table">
          <div className="ap-row ap-headrow" aria-hidden="true">
            <span>Person</span>
            <span>Role</span>
            <span>Stage</span>
            <span>Must-haves</span>
            <span>In stage</span>
          </div>
          <div ref={scroller} className="ap-scroll" onScroll={onScroll}>
            {shown.length ? (
              <ul
                className="ap-list"
                aria-label="Applicants"
                style={{ height: shown.length * rowH }}
              >
                {visible.map((r, i) => (
                  <li
                    key={r.key}
                    className="ap-item"
                    style={{
                      transform: `translateY(${String((first + i) * rowH)}px)`,
                      height: rowH,
                    }}
                  >
                    <button
                      type="button"
                      className="ap-row"
                      aria-pressed={r.key === sel}
                      data-stage={r.stage}
                      data-key={r.key}
                      onKeyDown={onKey}
                      onClick={() => setSel(r.key === sel ? null : r.key)}
                    >
                      <span className="ap-person">
                        <span className="ap-ava" aria-hidden="true">
                          {r.initials}
                        </span>
                        <span className="ap-who">
                          <span className="ap-name">{r.name}</span>
                          <span className="ap-sub">{r.headline || r.job}</span>
                        </span>
                      </span>
                      <span className="ap-job">{r.job}</span>
                      <span className="ap-stage">
                        <span className="ap-pill">{stageLabel.get(r.stage)}</span>
                      </span>
                      <span className="ap-fit">
                        <Dots r={r} />
                        <span className="ap-fitnum">
                          {r.wanted
                            ? `${String(r.wanted - r.missing.length)}/${String(r.wanted)}`
                            : "–"}
                          {r.proven ? <span className="ap-proof"> · {r.proven} proof</span> : null}
                        </span>
                      </span>
                      <span className="ap-days" data-stale={r.stale ? "" : undefined}>
                        {r.reply ? "Wrote to you" : `${String(r.days)}d`}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="ap-none sw-muted">No one matches these filters.</p>
            )}
          </div>
        </div>

        {picked ? (
          <aside className="ap-detail" aria-label={`${picked.name}, ${picked.job}`}>
            <button
              type="button"
              className="ap-close"
              onClick={() => setSel(null)}
              aria-label="Close"
            >
              ×
            </button>
            <p className="ap-kicker">
              <span className="ap-pill" data-stage={picked.stage}>
                {stageLabel.get(picked.stage)}
              </span>
              {picked.stale ? <span className="ap-warn">Waiting {picked.days} days</span> : null}
            </p>
            <h2 className="ap-dname">{picked.name}</h2>
            {picked.headline ? <p className="sw-muted ap-dhead">{picked.headline}</p> : null}
            <p className="sw-small">
              {picked.job} · {picked.source === "applied" ? "Applied" : "Sourced"}
            </p>
            <div className="ap-actions">
              {manages && picked.next ? (
                <form action={moveCandidateAction}>
                  <input type="hidden" name="companyId" value={companyId} />
                  <input type="hidden" name="jobId" value={picked.jobId} />
                  <input type="hidden" name="userId" value={picked.userId} />
                  <input type="hidden" name="stage" value={picked.next} />
                  <input type="hidden" name="from" value="applicants" />
                  <input type="hidden" name="query" value={qs} />
                  <button type="submit" className="sw-btn sw-btn-primary sw-btn-sm">
                    Move to {stageLabel.get(picked.next)}
                  </button>
                </form>
              ) : null}
              <Link
                href={`/employers/jobs/${picked.jobId}/candidates/${picked.userId}?company=${companyId}`}
                className="sw-btn sw-btn-secondary sw-btn-sm"
              >
                Open full profile
              </Link>
              <Link
                href={`/employers/jobs/${picked.jobId}/pipeline?company=${companyId}`}
                className="sw-btn sw-btn-quiet sw-btn-sm"
              >
                Role board
              </Link>
            </div>
            {picked.hidden ? (
              <p className="sw-small sw-muted">
                They’ve turned “open to work” off, so only their name shows.
              </p>
            ) : (
              <>
                {picked.wanted ? (
                  <p className="ap-fitline">
                    {picked.wanted - picked.missing.length} of {picked.wanted} must-haves,{" "}
                    {picked.proven} with proof
                  </p>
                ) : null}
                {(["backed", "shown", "stated"] as const).map((l) => {
                  const these = picked.skills.filter((s) => s.level === l);
                  return these.length ? (
                    <div key={l} className="ap-skillgroup">
                      <p className="ap-label">{LEVEL[l]}</p>
                      <ul className="ap-chips">
                        {these.map((s) => (
                          <li key={s.label} data-level={l}>
                            {s.label}
                          </li>
                        ))}
                      </ul>
                    </div>
                  ) : null;
                })}
                {picked.missing.length ? (
                  <div className="ap-skillgroup">
                    <p className="ap-label">Missing</p>
                    <ul className="ap-chips">
                      {picked.missing.map((s) => (
                        <li key={s} data-level="missing">
                          {s}
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
              </>
            )}
            <p className="ap-keys sw-small sw-muted">
              <span aria-hidden="true">↑ ↓ to move through the list · Esc to close</span>{" "}
              <ShortcutsButton />
            </p>
          </aside>
        ) : null}
      </div>
    </div>
  );
}

const LEVEL: Record<Level, string> = { backed: "Backed", shown: "Shown", stated: "Stated" };

function Dots({ r }: { r: ApplicantRow }) {
  if (!r.wanted) return null;
  return (
    <span className="ap-dots" aria-hidden="true">
      {r.skills.map((s) => (
        <span key={s.label} data-level={s.level} />
      ))}
      {r.missing.map((s) => (
        <span key={s} data-level="missing" />
      ))}
    </span>
  );
}

function Facet({
  title,
  options,
  on,
  onToggle,
  stage,
}: {
  title: string;
  options: { id: string; label: string; n: number }[];
  on: Set<string>;
  onToggle: (id: string) => void;
  stage?: boolean;
}) {
  return (
    <fieldset className="ap-facet">
      <legend>{title}</legend>
      <div className="ap-facet-opts">
        {options.map((o) => (
          <button
            key={o.id}
            type="button"
            aria-pressed={on.has(o.id)}
            data-stage={stage ? o.id : undefined}
            data-empty={o.n === 0 && !on.has(o.id) ? "" : undefined}
            onClick={() => onToggle(o.id)}
          >
            {o.label} <span className="sw-numeric">{o.n}</span>
          </button>
        ))}
      </div>
    </fieldset>
  );
}
