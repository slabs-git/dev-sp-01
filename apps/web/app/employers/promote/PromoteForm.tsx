"use client";

import { Button } from "@samepath/ui";
import { useState } from "react";

type Role = { id: string; title: string; company: string; meta: string };

/** The promotion form with a live preview of the home page slide. */
export function PromoteForm({
  roles,
  companyId,
  action,
  error,
  prices,
}: {
  roles: Role[];
  companyId: string;
  action: (formData: FormData) => Promise<void>;
  error?: { field: string; message: string } | undefined;
  /** Price per length (e.g. "$149") when promotions are paid; absent while they're free. */
  prices?: Record<number, string> | undefined;
}) {
  const [jobId, setJobId] = useState(roles[0]?.id ?? "");
  const [headline, setHeadline] = useState("");
  const [pitch, setPitch] = useState("");
  const role = roles.find((r) => r.id === jobId) ?? roles[0];
  const err = (f: string) => (error?.field === f ? error.message : undefined);

  return (
    <div className="promote-grid">
      <form action={action} className="promote-form">
        <input type="hidden" name="companyId" value={companyId} />
        {error && !["jobId", "headline", "pitch", "days"].includes(error.field) ? (
          <p className="sw-field-error" role="alert">
            {error.message}
          </p>
        ) : null}
        <div className="sw-field">
          <label htmlFor="p-role" className="sw-field-label">
            Role to promote
          </label>
          <select
            id="p-role"
            name="jobId"
            className="sw-select"
            value={jobId}
            onChange={(e) => setJobId(e.target.value)}
            aria-describedby={err("jobId") ? "p-role-err" : undefined}
          >
            {roles.map((r) => (
              <option key={r.id} value={r.id}>
                {r.title}
              </option>
            ))}
          </select>
          {err("jobId") ? (
            <span id="p-role-err" className="sw-field-error">
              {err("jobId")}
            </span>
          ) : null}
        </div>
        <div className="sw-field">
          <label htmlFor="p-headline" className="sw-field-label">
            Headline
          </label>
          <input
            id="p-headline"
            name="headline"
            className="sw-input"
            maxLength={70}
            value={headline}
            onChange={(e) => setHeadline(e.target.value)}
            aria-describedby="p-headline-hint"
            aria-invalid={err("headline") ? true : undefined}
          />
          <span
            id="p-headline-hint"
            className={err("headline") ? "sw-field-error" : "sw-field-hint"}
          >
            {err("headline") ??
              `What makes this role worth a look. ${String(70 - headline.length)} characters left.`}
          </span>
        </div>
        <div className="sw-field">
          <label htmlFor="p-pitch" className="sw-field-label">
            Pitch
          </label>
          <textarea
            id="p-pitch"
            name="pitch"
            className="sw-input textarea"
            rows={3}
            maxLength={140}
            value={pitch}
            onChange={(e) => setPitch(e.target.value)}
            aria-describedby="p-pitch-hint"
            aria-invalid={err("pitch") ? true : undefined}
          />
          <span id="p-pitch-hint" className={err("pitch") ? "sw-field-error" : "sw-field-hint"}>
            {err("pitch") ??
              `One or two plain sentences. No claims you can’t back up. ${String(140 - pitch.length)} left.`}
          </span>
        </div>
        <fieldset className="promote-days">
          <legend className="sw-field-label">How long</legend>
          {[7, 14, 30].map((d) => (
            <label key={d} className="sp-check">
              <input type="radio" name="days" value={d} defaultChecked={d === 14} />
              <span>
                {d} days
                {prices?.[d] ? (
                  <span className="sw-numeric promote-price"> · {prices[d]}</span>
                ) : null}
              </span>
            </label>
          ))}
        </fieldset>
        <p className="sw-small sw-muted">
          {prices
            ? "You pay at checkout, then we review it within one business day. If we don’t approve it, you get a full refund. "
            : "We review promotions within one business day. "}
          They show under the home page search, labelled “Promoted”, take turns with other
          promotions, and stop when the role closes.
        </p>
        <div>
          <Button type="submit" variant="primary">
            {prices ? "Continue to payment" : "Submit for review"}
          </Button>
        </div>
      </form>

      <div className="promote-preview" aria-label="Preview of the slide">
        <p className="sw-label">Preview</p>
        <div className="promo-slide is-preview">
          <span className="promo-tag">Promoted</span>
          <div className="promo-copy">
            <p className="promo-headline">{headline || "Your headline goes here"}</p>
            <p className="promo-pitch">
              {pitch || "A sentence or two about the role, the team and the skills you need."}
            </p>
            <p className="promo-role">
              <strong>{role?.company}</strong> · {role?.title} · {role?.meta}
            </p>
          </div>
          <span className="promo-cta" aria-hidden="true">
            See the role →
          </span>
        </div>
      </div>
    </div>
  );
}
