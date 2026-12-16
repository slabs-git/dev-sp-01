"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import type { SkillMapData } from "@samepath/employers";
import {
  createGarden,
  GROWTH,
  GROWTH_LABEL,
  type Garden,
  type GardenPick,
  type GardenStage,
} from "./engine";
import "./garden.css";

const LEVEL_LABEL = { backed: "Backed", shown: "Shown", stated: "Stated" } as const;

/**
 * The skills garden on the employer home. The canvas is a picture of the same thing the panel lists:
 * every control in the scene has a button in the panel, so the garden works by keyboard and screen
 * reader too.
 */
export function SkillGarden({ data, companyId }: { data: SkillMapData; companyId: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const garden = useRef<Garden | null>(null);
  const [pick, setPick] = useState<GardenPick>(null);
  const [skill, setSkill] = useState<string | null>(null);
  const [find, setFind] = useState("");
  const [hover, setHover] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const q = `?company=${companyId}`;

  useEffect(() => {
    if (!canvas.current) return;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    try {
      garden.current = createGarden(
        canvas.current,
        {
          roles: data.roles,
          people: data.people.map((p) => ({ ...p, stage: p.stage as GardenStage })),
        },
        {
          reducedMotion: still,
          onPick: (p) => {
            setSkill(null);
            setPick(p);
          },
          onHover: setHover,
        },
      );
    } catch {
      // No 2D canvas (very old browser): the panel still lists everyone.
      queueMicrotask(() => setFailed(true));
    }
    return () => garden.current?.destroy();
  }, [data]);

  const choose = (p: GardenPick) => {
    setSkill(null);
    garden.current?.highlightSkill(null);
    setPick(p);
    garden.current?.pick(p);
  };
  const light = (key: string | null) => {
    setSkill(key);
    if (key) {
      setPick(null);
      garden.current?.pick(null);
    }
    garden.current?.highlightSkill(key);
  };

  const roleById = useMemo(() => new Map(data.roles.map((r) => [r.id, r])), [data.roles]);
  const person =
    pick?.kind === "person" ? data.people.find((p) => p.userId === pick.id) : undefined;
  const role = pick?.kind === "role" ? roleById.get(pick.id) : undefined;
  const shownSkills = data.skills
    .filter((s) => !find.trim() || s.label.toLowerCase().includes(find.trim().toLowerCase()))
    .slice(0, find.trim() ? 24 : 10);

  return (
    <section className="garden" aria-labelledby="garden-title">
      <header className="garden-head">
        <h2 id="garden-title" className="sw-h2">
          Skills garden
        </h2>
        <p className="sw-muted">
          Each role is a bed and each person a plant, grown as far as they’ve come. Leaves are their
          skills; roots join people who share one. Pick a plant to open its skills.
        </p>
      </header>
      <div className="garden-body">
        <div className="garden-stage">
          {failed ? (
            <p className="garden-fallback sw-muted">
              This browser can’t draw the garden. Everyone is listed alongside.
            </p>
          ) : (
            <canvas ref={canvas} className="garden-canvas" aria-hidden="true" />
          )}
          <p className="garden-hover" aria-hidden="true" data-on={hover ? "" : undefined}>
            {hover}
          </p>
          <div className="garden-tools" role="group" aria-label="Move the view">
            <button type="button" onClick={() => garden.current?.turn(-1)} aria-label="Turn left">
              ↺
            </button>
            <button type="button" onClick={() => garden.current?.turn(1)} aria-label="Turn right">
              ↻
            </button>
            <button type="button" onClick={() => garden.current?.zoom(0.8)} aria-label="Closer">
              +
            </button>
            <button type="button" onClick={() => garden.current?.zoom(1.25)} aria-label="Farther">
              −
            </button>
          </div>
        </div>

        <div className="garden-panel" aria-live="polite">
          {person ? (
            <PersonPanel
              person={person}
              roleTitle={(id) => roleById.get(id)?.title ?? "Role"}
              wanted={(id) => roleById.get(id)?.wanted.length ?? 0}
              q={q}
              back={() => choose(null)}
            />
          ) : role ? (
            <div className="garden-card">
              <button type="button" className="garden-back" onClick={() => choose(null)}>
                ← Whole garden
              </button>
              <p className="garden-kicker">Bed</p>
              <h3 className="garden-name">{role.title}</h3>
              {role.wanted.length ? (
                <>
                  <p className="garden-label">Must-haves across the bed</p>
                  <ul className="garden-cover">
                    {role.wanted.map((k) => {
                      const here = data.people.filter((p) => p.roles.some((r) => r.id === role.id));
                      const have = here.filter((p) => p.skills.some((s) => s.key === k));
                      const proven = have.filter((p) =>
                        p.skills.some((s) => s.key === k && s.level !== "stated"),
                      );
                      const label =
                        data.skills.find((s) => s.key === k)?.label ??
                        k.charAt(0).toUpperCase() + k.slice(1);
                      return (
                        <li key={k}>
                          <span>{label}</span>
                          <span className="sw-small sw-muted">
                            {have.length} of {here.length}
                            {have.length ? `, ${String(proven.length)} with proof` : ""}
                          </span>
                          <span
                            className="garden-bar"
                            style={{
                              ["--w" as string]: `${String(here.length ? (have.length / here.length) * 100 : 0)}%`,
                            }}
                            aria-hidden="true"
                          />
                        </li>
                      );
                    })}
                  </ul>
                </>
              ) : null}
              <PeopleList
                people={data.people.filter((p) => p.roles.some((r) => r.id === role.id))}
                onPick={(id) => choose({ kind: "person", id })}
              />
              <Link
                href={`/employers/jobs/${role.id}/pipeline${q}`}
                className="sw-btn sw-btn-secondary sw-btn-sm"
              >
                Open the board
              </Link>
            </div>
          ) : (
            <div className="garden-card">
              <label className="garden-label" htmlFor="garden-find">
                Find a skill
              </label>
              <input
                id="garden-find"
                className="sw-input"
                type="search"
                value={find}
                onChange={(e) => setFind(e.target.value)}
                placeholder="SQL, forecasting, Figma…"
                autoComplete="off"
              />
              {shownSkills.length ? (
                <ul className="garden-chips" aria-label="Skills in the garden">
                  {shownSkills.map((s) => (
                    <li key={s.key}>
                      <button
                        type="button"
                        aria-pressed={skill === s.key}
                        data-wanted={s.wanted ? "" : undefined}
                        onClick={() => light(skill === s.key ? null : s.key)}
                      >
                        {s.label} <span className="sw-numeric">{s.count}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="sw-small sw-muted">No one in play lists that skill yet.</p>
              )}
              {skill ? (
                <p className="sw-small garden-skillnote" role="status">
                  {data.people.filter((p) => p.skills.some((s) => s.key === skill)).length} in the
                  garden have {data.skills.find((s) => s.key === skill)?.label ?? skill}. Their
                  roots are lit.
                </p>
              ) : null}
              {data.roles
                .filter((r) => data.people.some((p) => p.roles.some((x) => x.id === r.id)))
                .map((r) => (
                  <div key={r.id} className="garden-bed">
                    <button
                      type="button"
                      className="garden-bed-title"
                      onClick={() => choose({ kind: "role", id: r.id })}
                    >
                      {r.title}
                    </button>
                    <PeopleList
                      people={data.people.filter((p) => p.roles[0]?.id === r.id)}
                      onPick={(id) => choose({ kind: "person", id })}
                    />
                  </div>
                ))}
              {data.more ? (
                <p className="sw-small sw-muted">
                  {data.more} more in play; the garden shows the furthest along.
                </p>
              ) : null}
            </div>
          )}
        </div>
      </div>
      <ul className="garden-legend sw-small" aria-label="How to read the garden">
        {GROWTH_LABEL.map((label, i) => (
          <li key={label}>
            <span className="garden-glyph" data-growth={i} aria-hidden="true" />
            {label}
            <span className="sw-muted"> {GROWTH_HINT[i]}</span>
          </li>
        ))}
        <li>
          <span className="garden-leaf" data-level="backed" aria-hidden="true" />
          Backed
        </li>
        <li>
          <span className="garden-leaf" data-level="shown" aria-hidden="true" />
          Shown
        </li>
        <li>
          <span className="garden-leaf" data-level="stated" aria-hidden="true" />
          Stated
        </li>
      </ul>
    </section>
  );
}

const GROWTH_HINT = ["shortlisted", "applied", "screening", "interviewing", "offer", "hired"];

function PeopleList({
  people,
  onPick,
}: {
  people: SkillMapData["people"];
  onPick: (id: string) => void;
}) {
  if (!people.length) return null;
  return (
    <ul className="garden-people">
      {people.map((p) => (
        <li key={p.userId}>
          <button type="button" onClick={() => onPick(p.userId)}>
            <span
              className="garden-glyph"
              data-growth={GROWTH[p.stage as GardenStage]}
              aria-hidden="true"
            />
            <span className="garden-person-name">{p.name}</span>
            <span className="sw-small sw-muted">
              {GROWTH_LABEL[GROWTH[p.stage as GardenStage]]}
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}

function PersonPanel({
  person,
  roleTitle,
  wanted,
  q,
  back,
}: {
  person: SkillMapData["people"][number];
  roleTitle: (id: string) => string;
  wanted: (id: string) => number;
  q: string;
  back: () => void;
}) {
  const growth = GROWTH[person.stage as GardenStage];
  const must = person.skills.filter((s) => s.wanted);
  const total = must.length + person.gaps.length;
  const first = person.roles[0];
  return (
    <div className="garden-card">
      <button type="button" className="garden-back" onClick={back}>
        ← Whole garden
      </button>
      <p className="garden-kicker">
        <span className="garden-glyph" data-growth={growth} aria-hidden="true" />
        {GROWTH_LABEL[growth]}
      </p>
      <h3 className="garden-name">{person.name}</h3>
      {person.headline ? <p className="sw-small sw-muted">{person.headline}</p> : null}
      <ul className="garden-roles sw-small">
        {person.roles.map((r) => (
          <li key={r.id} data-stage={r.stage}>
            {roleTitle(r.id)} <span className="garden-stage-pill">{r.label}</span>
          </li>
        ))}
      </ul>
      {total && first && wanted(first.id) ? (
        <p className="garden-fit">
          {must.length} of {total} must-haves, {must.filter((s) => s.level !== "stated").length}{" "}
          with proof
        </p>
      ) : null}
      {(["backed", "shown", "stated"] as const).map((level) => {
        const these = person.skills.filter((s) => s.level === level);
        return these.length ? (
          <div key={level}>
            <p className="garden-label">
              <span className="garden-leaf" data-level={level} aria-hidden="true" />
              {LEVEL_LABEL[level]}
            </p>
            <ul className="garden-chips is-static">
              {these.map((s) => (
                <li key={s.key} data-wanted={s.wanted ? "" : undefined}>
                  {s.label}
                </li>
              ))}
            </ul>
          </div>
        ) : null;
      })}
      {person.gaps.length ? (
        <div>
          <p className="garden-label">
            <span className="garden-leaf" data-level="missing" aria-hidden="true" />
            Not grown yet
          </p>
          <ul className="garden-chips is-static is-gap">
            {person.gaps.map((g) => (
              <li key={g}>{g}</li>
            ))}
          </ul>
        </div>
      ) : null}
      {first ? (
        <Link
          href={`/employers/jobs/${first.id}/candidates/${person.userId}${q}`}
          className="sw-btn sw-btn-primary sw-btn-sm"
        >
          Open {person.name}’s page
        </Link>
      ) : null}
    </div>
  );
}
