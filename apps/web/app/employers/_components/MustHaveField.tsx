"use client";

import { useEffect, useRef, useState } from "react";

type Suggestion = { key: string; label: string };

const MAX = 5;

/**
 * The must-have skills on the post form. It reads the title and description as they're typed and
 * offers the skills it finds; a click adds one. It also notices a degree requirement and asks which
 * skill the degree stands for. Without JavaScript it's a plain text field.
 */
export function MustHaveField({
  defaultValue,
  error,
}: {
  defaultValue?: string | undefined;
  error?: string | undefined;
}) {
  const [value, setValue] = useState(defaultValue ?? "");
  const [suggested, setSuggested] = useState<Suggestion[]>([]);
  const [degree, setDegree] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const form = document.getElementById("must-have")?.closest("form");
    const title = form?.querySelector<HTMLInputElement>('[name="title"]');
    const description = form?.querySelector<HTMLTextAreaElement>('[name="description"]');
    if (!title || !description) return;
    const look = () => {
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => {
        if (!title.value.trim() && description.value.trim().length < 40) return;
        fetch("/api/employers/skill-suggest", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ title: title.value, description: description.value }),
        })
          .then((r) => (r.ok ? r.json() : null))
          .then((d: { skills?: Suggestion[]; degree?: string | null } | null) => {
            if (!d) return;
            setSuggested(d.skills ?? []);
            setDegree(d.degree ?? null);
          })
          .catch(() => undefined);
      }, 500);
    };
    title.addEventListener("input", look);
    description.addEventListener("input", look);
    look();
    return () => {
      title.removeEventListener("input", look);
      description.removeEventListener("input", look);
      if (timer.current) clearTimeout(timer.current);
    };
  }, []);

  const picked = value
    .split(/[,;\n]/)
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  const offers = suggested.filter(
    (s) => !picked.includes(s.key) && !picked.includes(s.label.toLowerCase()),
  );
  const add = (label: string) =>
    setValue((v) => (v.trim() ? `${v.trim().replace(/[,;]$/, "")}, ${label}` : label));

  return (
    <div className="sw-field must-have">
      <label htmlFor="must-have" className="sw-field-label">
        Must-have skills <span className="sw-muted">(up to {MAX})</span>
      </label>
      <input
        id="must-have"
        name="mustHaveSkills"
        className="sw-input"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        placeholder="SQL, Forecasting, Excel"
        maxLength={220}
        aria-describedby="must-have-hint"
        aria-invalid={error ? true : undefined}
      />
      {error ? (
        <span id="must-have-hint" className="sw-field-error">
          {error}
        </span>
      ) : (
        <span id="must-have-hint" className="sw-field-hint">
          The few skills the role can’t do without. Applicants are ordered by how many they show,
          and how well each is backed. Nobody is rejected automatically.
        </span>
      )}
      {offers.length && picked.length < MAX ? (
        <p className="must-have-offers" aria-live="polite">
          <span className="sw-small sw-muted">Found in your post:</span>
          {offers.slice(0, 8).map((s) => (
            <button
              key={s.key}
              type="button"
              className="must-have-offer"
              onClick={() => add(s.label)}
            >
              + {s.label}
            </button>
          ))}
        </p>
      ) : null}
      {degree ? (
        <p className="must-have-degree sw-small" role="note">
          Your post asks for a degree (“{degree}”). Which skill does the degree stand for? Naming
          that skill here keeps people who learned it another way.
        </p>
      ) : null}
    </div>
  );
}
