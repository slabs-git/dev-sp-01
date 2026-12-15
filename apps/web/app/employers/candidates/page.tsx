import type { Metadata } from "next";
import Link from "next/link";
import {
  companyListings,
  hasFilters,
  invitesThisMonth,
  listTalentSearches,
  markTalentSearchViewed,
  parseTalentFilters,
  searchTalent,
  STAGE_LABEL,
  talentQuery,
  type TalentResult,
} from "@samepath/employers";
import { PROOF_LABEL, RARITIES, RARITY_LABEL, skillLabel } from "@samepath/members";
import { Button } from "@samepath/ui";
import { db } from "@/lib/db";
import { requireCompanyFeature } from "@/lib/billing";
import { requireManager } from "@/lib/employer";
import { deleteTalentSearchAction, saveTalentSearchAction, shortlistAction } from "../actions";
import { EmployerNav } from "../_components/EmployerNav";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Find candidates", robots: { index: false } };

type Props = { searchParams: Promise<Record<string, string | undefined>> };

const WORK: Record<TalentResult["workPref"], string> = {
  remote: "Wants remote",
  hybrid: "Open to hybrid",
  onsite: "Prefers on-site",
  unknown: "Any arrangement",
};

export default async function FindCandidatesPage({ searchParams }: Props) {
  const sp = await searchParams;
  const { userId, membership } = await requireManager(sp.company, "/employers/candidates");
  await requireCompanyFeature(membership.companyId, "candidates", "/employers/candidates");
  const companyId = membership.companyId;
  const params = new URLSearchParams();
  for (const k of ["skills", "place", "work", "verified", "tier", "proof"]) {
    const v = sp[k];
    if (v) params.set(k, v);
  }
  const filters = parseTalentFilters(params);
  const searching = hasFilters(filters);
  if (sp.open) await markTalentSearchViewed(db(), userId, sp.open);
  const [found, saved, listings, quota] = await Promise.all([
    searchTalent(db(), companyId, filters),
    listTalentSearches(db(), companyId, userId),
    companyListings(db(), companyId),
    invitesThisMonth(db(), companyId),
  ]);
  const live = listings.filter((l) => l.status === "live");
  const query = talentQuery(filters);
  const q = `?company=${companyId}`;

  return (
    <div className="sw-container control">
      <EmployerNav companyId={companyId} current="candidates" role={membership.role} />
      <header className="control-head">
        <div>
          <h1 className="sw-h1">Find candidates</h1>
          <p className="sw-muted team-lede">
            Everyone open to work on samepath, searched by skill, place and proof. You see skills,
            work and verification. Never a photo, email address or pay expectations.
          </p>
          <p className="sw-small sw-muted">
            Only people who switched on “open to work” appear here.{" "}
            <strong className="sw-numeric">{quota.left}</strong> of {quota.limit} invites left this
            month. Each invite tells the person which of the role’s skills they show.
          </p>
        </div>
      </header>
      {sp.saved ? (
        <p className="notice" role="status">
          Search saved. It shows how many people are new each time you come back.
        </p>
      ) : sp.done === "shortlisted" ? (
        <p className="notice" role="status">
          Added to the shortlist.
        </p>
      ) : null}
      {sp.error ? (
        <p className="sw-field-error" role="alert">
          {sp.error}
        </p>
      ) : null}

      <div className="control-cols talent-cols">
        <div className="control-main">
          <form className="talent-form" role="search" aria-label="Candidates">
            <input type="hidden" name="company" value={companyId} />
            <div className="sw-field talent-skills">
              <label htmlFor="t-skills" className="sw-field-label">
                Skills
              </label>
              <input
                id="t-skills"
                name="skills"
                className="sw-input"
                defaultValue={sp.skills ?? ""}
                placeholder="Go, PostgreSQL, Kafka"
              />
            </div>
            <div className="sw-field">
              <label htmlFor="t-place" className="sw-field-label">
                Place
              </label>
              <input
                id="t-place"
                name="place"
                className="sw-input"
                defaultValue={sp.place ?? ""}
                placeholder="City or remote"
              />
            </div>
            <div className="sw-field">
              <label htmlFor="t-work" className="sw-field-label">
                Work
              </label>
              <select id="t-work" name="work" className="sw-input" defaultValue={filters.work}>
                <option value="">Any</option>
                <option value="remote">Remote</option>
                <option value="hybrid">Hybrid</option>
                <option value="onsite">On-site</option>
              </select>
            </div>
            <div className="sw-field">
              <label htmlFor="t-tier" className="sw-field-label">
                Profile at least
              </label>
              <select id="t-tier" name="tier" className="sw-input" defaultValue={filters.tier}>
                <option value="">Any</option>
                {RARITIES.slice(1).map((r) => (
                  <option key={r} value={r}>
                    {RARITY_LABEL[r]}
                  </option>
                ))}
              </select>
            </div>
            <div className="sw-field">
              <label htmlFor="t-proof" className="sw-field-label">
                Proof for those skills
              </label>
              <select id="t-proof" name="proof" className="sw-input" defaultValue={filters.proof}>
                <option value="">Any</option>
                <option value="shown">Shown or backed</option>
                <option value="backed">Backed only</option>
              </select>
            </div>
            <label className="sw-check talent-verified">
              <input type="checkbox" name="verified" value="1" defaultChecked={filters.verified} />
              <span>Verified work only</span>
            </label>
            <div className="talent-go">
              <Button type="submit" variant="primary" size="sm">
                Search
              </Button>
            </div>
          </form>

          <p className="sw-small sw-muted talent-count" role="status">
            {found.total === 0
              ? searching
                ? "Nobody matches all of that yet. Try fewer filters."
                : "Nobody is open to work yet."
              : `${found.total.toLocaleString("en-US")} ${found.total === 1 ? "person" : "people"} open to work${searching ? (found.total === 1 ? " matches" : " match") : ""}${found.total > found.results.length ? `. Best ${String(found.results.length)} shown` : ""}.`}
          </p>

          {found.results.length ? (
            <ol className="cand-list">
              {found.results.map((c) => (
                <li
                  key={c.userId}
                  className="cand"
                  data-score={(c.score ?? 0) >= 50 ? "strong" : "partial"}
                >
                  <div className="cand-head">
                    <span className="cand-avatar" aria-hidden="true">
                      {c.initials || "?"}
                    </span>
                    <div className="cand-who">
                      <h2 className="cand-name">
                        {c.handle ? <Link href={`/p/${c.handle}`}>{c.name}</Link> : c.name}
                      </h2>
                      <p className="cand-headline">{c.headline || "No headline yet"}</p>
                    </div>
                    {c.score !== null ? (
                      <div className="cand-score">
                        <span className="cand-score-n sw-numeric">{c.score}%</span>
                        <span className="cand-score-bar" aria-hidden="true">
                          <span style={{ width: `${String(c.score)}%` }} />
                        </span>
                        <span className="cand-score-label">of your skills</span>
                      </div>
                    ) : null}
                  </div>
                  <ul className="cand-skills" aria-label={`Skills for ${c.name}`}>
                    {c.matched.map((s) => (
                      <li key={s} className="has" data-level={c.levels[s]}>
                        <span aria-hidden="true">✓</span> {skillLabel(s)}
                        <span className="sw-visually-hidden"> (searched)</span>
                        <span className="cand-skill-level">
                          {" "}
                          · {PROOF_LABEL[c.levels[s] ?? "stated"]}
                        </span>
                      </li>
                    ))}
                    {c.otherSkills.map((s) => (
                      <li key={s} className="also">
                        {skillLabel(s)}
                      </li>
                    ))}
                  </ul>
                  <dl className="cand-facts">
                    <div>
                      <dt>Profile</dt>
                      <dd>
                        <span className={`cand-tier tier-${c.tier}`}>{RARITY_LABEL[c.tier]}</span>{" "}
                        <span className="sw-numeric">{c.strength}/100</span>
                      </dd>
                    </div>
                    <div>
                      <dt>Verified</dt>
                      <dd>
                        {c.verified
                          ? `${String(c.verified)} ${c.verified === 1 ? "proof" : "proofs"}`
                          : "Not yet"}
                      </dd>
                    </div>
                    <div>
                      <dt>Work</dt>
                      <dd>
                        {WORK[c.workPref]}
                        {c.locations.length ? ` · ${c.locations.join(", ")}` : ""}
                      </dd>
                    </div>
                  </dl>
                  {c.recent.length ? (
                    <ul className="cand-recent" aria-label={`Recent milestones for ${c.name}`}>
                      {c.recent.map((b, i) => (
                        <li key={`${b.title}-${String(i)}`}>
                          <strong>{b.title}</strong>
                          {b.org ? ` · ${b.org}` : ""}
                        </li>
                      ))}
                    </ul>
                  ) : null}
                  <div className="cand-actions">
                    {c.inPipeline.length ? (
                      <p className="sw-small talent-in">
                        In your pipeline:{" "}
                        {c.inPipeline.map((p, i) => (
                          <span key={p.jobId}>
                            {i ? ", " : ""}
                            <Link href={`/employers/jobs/${p.jobId}/candidates/${c.userId}${q}`}>
                              {p.title} ({STAGE_LABEL[p.stage]})
                            </Link>
                          </span>
                        ))}
                      </p>
                    ) : null}
                    {live.length ? (
                      <form action={shortlistAction} className="pipe-move talent-shortlist">
                        <input type="hidden" name="companyId" value={companyId} />
                        <input type="hidden" name="userId" value={c.userId} />
                        <input type="hidden" name="from" value="search" />
                        <input type="hidden" name="query" value={query} />
                        <label className="sw-visually-hidden" htmlFor={`role-${c.userId}`}>
                          Role to shortlist {c.name} for
                        </label>
                        <select
                          id={`role-${c.userId}`}
                          name="jobId"
                          className="sw-input pipe-move-select"
                        >
                          {live.map((l) => (
                            <option key={l.id} value={l.id}>
                              {l.title}
                            </option>
                          ))}
                        </select>
                        <Button
                          type="submit"
                          variant="secondary"
                          size="sm"
                          aria-label={`Shortlist ${c.name}`}
                        >
                          Shortlist
                        </Button>
                      </form>
                    ) : (
                      <p className="sw-small sw-muted">
                        Shortlisting opens once you have a live role.
                      </p>
                    )}
                  </div>
                </li>
              ))}
            </ol>
          ) : null}
        </div>

        <aside className="control-aside">
          <section className="side-panel" aria-labelledby="saved-h">
            <h2 id="saved-h" className="side-title">
              Saved searches
            </h2>
            {saved.length ? (
              <ul className="saved-talent">
                {saved.map((s) => (
                  <li key={s.id}>
                    <Link href={`/employers/candidates${q}&${s.query}&open=${s.id}`}>{s.name}</Link>
                    {s.fresh ? <span className="new-pill">{s.fresh} new</span> : null}
                    <form action={deleteTalentSearchAction}>
                      <input type="hidden" name="companyId" value={companyId} />
                      <input type="hidden" name="id" value={s.id} />
                      <button type="submit" className="link-button" aria-label={`Delete ${s.name}`}>
                        Delete
                      </button>
                    </form>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="sw-small sw-muted">
                Save a search to come back to it. It counts people who are new or updated since you
                last looked.
              </p>
            )}
            {searching ? (
              <form action={saveTalentSearchAction} className="note-form">
                <input type="hidden" name="companyId" value={companyId} />
                <input type="hidden" name="query" value={query} />
                <label htmlFor="save-name" className="sw-field-label">
                  Name this search
                </label>
                <input
                  id="save-name"
                  name="name"
                  className="sw-input"
                  maxLength={60}
                  defaultValue={filters.skills.map(skillLabel).join(", ").slice(0, 60)}
                />
                <div>
                  <Button type="submit" variant="secondary" size="sm">
                    Save search
                  </Button>
                </div>
              </form>
            ) : null}
          </section>
        </aside>
      </div>
    </div>
  );
}
