"use client";

import { Badge, Button, Card, Input, Select } from "@samepath/ui";
import { useActionState, useState } from "react";
import {
  importResumeAction,
  readResumeAction,
  type ResumeImportState,
  type ResumeReadState,
} from "./actions";

type Existing = { title: string; org: string | null };

const hasDetails = (d: {
  name: string;
  summary: string;
  email: string;
  phone: string;
  links: string[];
  languages: string;
}) => !!(d.name || d.summary || d.email || d.phone || d.links.length || d.languages);

const key = (title: string, org: string | null) =>
  `${title.trim().toLowerCase()}|${(org ?? "").trim().toLowerCase()}`;

/**
 * Upload a resume, review what we read from it, and add the blocks you keep. Nothing is saved
 * until "Add milestones"; the file itself is never stored.
 */
export function ResumeImport({
  existing,
  kinds,
  open,
}: {
  existing: Existing[];
  /** Block kinds for the select, passed in so the members package stays out of the client bundle. */
  kinds: { value: string; label: string }[];
  open: boolean;
}) {
  const [read, readAction, reading] = useActionState<ResumeReadState, FormData>(readResumeAction, {
    status: "idle",
  });
  const [saveError, saveAction, saving] = useActionState<ResumeImportState, FormData>(
    importResumeAction,
    null,
  );
  // "Start over" hides the review until the next upload.
  const [dismissed, setDismissed] = useState<number | null>(null);
  const draft = read.status === "draft" && read.at !== dismissed ? read : null;
  const have = new Set(existing.map((e) => key(e.title, e.org)));

  if (draft) {
    return (
      <Card id="import" className="block-form-card resume-card" aria-labelledby="import-heading">
        <h3 id="import-heading" className="sw-h3">
          Check what we read from your resume
        </h3>
        <p className="sw-small sw-muted">
          Fix anything we got wrong, untick what you don’t want, then add the milestones. Nothing is
          saved until you do, and we don’t keep the file.
        </p>
        {saveError && saveError.index < 0 ? (
          <p className="sw-field-error" role="alert">
            {saveError.message}
          </p>
        ) : null}
        <form action={saveAction} className="block-form">
          <input type="hidden" name="count" value={draft.blocks.length} />
          <ol className="resume-drafts">
            {draft.blocks.map((b, i) => {
              const dup = have.has(key(b.title, b.org));
              const err = (f: string) =>
                saveError?.index === i && saveError.field === f ? saveError.message : undefined;
              const otherErr =
                saveError?.index === i &&
                !["title", "org", "start", "end", "outcomes", "skills"].includes(saveError.field)
                  ? saveError.message
                  : undefined;
              return (
                <li key={`${String(draft.at)}-${String(i)}`} className="resume-draft">
                  <fieldset>
                    <legend className="resume-draft-head">
                      <label className="resume-keep">
                        <input type="checkbox" name={`keep-${i}`} defaultChecked={!dup} />
                        <span>
                          Add <strong>{b.title}</strong>
                          {b.org ? ` at ${b.org}` : ""}
                        </span>
                      </label>
                      {dup ? <Badge dot={false}>Already on your profile</Badge> : null}
                    </legend>
                    {otherErr ? (
                      <p className="sw-field-error" role="alert">
                        {otherErr}
                      </p>
                    ) : null}
                    <div className="form-row">
                      <Select
                        name={`type-${i}`}
                        label="Kind"
                        options={kinds}
                        defaultValue={b.type}
                      />
                      <Input
                        name={`title-${i}`}
                        label="Role or project"
                        defaultValue={b.title}
                        maxLength={120}
                        error={err("title")}
                      />
                      <Input
                        name={`org-${i}`}
                        label="Company or context"
                        defaultValue={b.org}
                        maxLength={120}
                        error={err("org")}
                      />
                    </div>
                    <div className="form-row">
                      <Input
                        name={`start-${i}`}
                        type="month"
                        label="Started"
                        defaultValue={b.start}
                        error={err("start")}
                      />
                      <Input
                        name={`end-${i}`}
                        type="month"
                        label="Ended"
                        hint="Empty if current"
                        defaultValue={b.end}
                        error={err("end")}
                      />
                    </div>
                    <div className="sw-field">
                      <label htmlFor={`outcomes-${i}`} className="sw-field-label">
                        Outcomes, one per line
                      </label>
                      <textarea
                        id={`outcomes-${i}`}
                        name={`outcomes-${i}`}
                        className="sw-input textarea"
                        rows={Math.max(2, Math.min(5, b.outcomes.length))}
                        defaultValue={b.outcomes.join("\n")}
                        aria-invalid={err("outcomes") ? true : undefined}
                      />
                      {err("outcomes") ? (
                        <span className="sw-field-error">{err("outcomes")}</span>
                      ) : null}
                    </div>
                    <Input
                      name={`skills-${i}`}
                      label="Skills used"
                      hint="Comma separated"
                      defaultValue={b.skills.join(", ")}
                      error={err("skills")}
                    />
                  </fieldset>
                </li>
              );
            })}
          </ol>
          {hasDetails(draft.details) ? (
            <fieldset className="resume-draft resume-details">
              <legend className="resume-draft-head">
                <label className="resume-keep">
                  <input type="checkbox" name="use-details" defaultChecked />
                  <span>
                    Use these on <strong>your resume</strong>
                  </span>
                </label>
              </legend>
              <p className="sw-small sw-muted">
                They fill in only what your resume doesn’t have yet, and you can change them on your
                resume page.
              </p>
              {draft.details.name ? (
                <Input name="d-name" label="Name" defaultValue={draft.details.name} />
              ) : null}
              {draft.details.summary ? (
                <div className="sw-field">
                  <label htmlFor="d-summary" className="sw-field-label">
                    Summary
                  </label>
                  <textarea
                    id="d-summary"
                    name="d-summary"
                    className="sw-input textarea"
                    rows={3}
                    maxLength={800}
                    defaultValue={draft.details.summary}
                  />
                </div>
              ) : null}
              <div className="form-row">
                {draft.details.email ? (
                  <Input name="d-email" label="Email" defaultValue={draft.details.email} />
                ) : null}
                {draft.details.phone ? (
                  <Input name="d-phone" label="Phone" defaultValue={draft.details.phone} />
                ) : null}
              </div>
              {draft.details.links.length ? (
                <div className="sw-field">
                  <label htmlFor="d-links" className="sw-field-label">
                    Links, one per line
                  </label>
                  <textarea
                    id="d-links"
                    name="d-links"
                    className="sw-input textarea"
                    rows={Math.min(4, draft.details.links.length)}
                    defaultValue={draft.details.links.join("\n")}
                  />
                </div>
              ) : null}
              {draft.details.languages ? (
                <Input
                  name="d-languages"
                  label="Languages"
                  defaultValue={draft.details.languages}
                />
              ) : null}
            </fieldset>
          ) : null}
          {draft.skipped.length ? (
            <p className="sw-small sw-muted">
              We didn’t read {draft.skipped.join(", ")}. Add anything there that matters as a
              milestone below.
            </p>
          ) : null}
          {draft.otherSkills.length ? (
            <p className="sw-small">
              Also listed on your resume: {draft.otherSkills.join(", ")}. Add each to the milestones
              where you used it.
            </p>
          ) : null}
          <div className="resume-actions">
            <Button type="submit" variant="primary" disabled={saving}>
              {saving ? "Adding…" : "Add milestones"}
            </Button>
            <Button
              type="button"
              variant="quiet"
              onClick={() => {
                setDismissed(draft.at);
              }}
            >
              Start over
            </Button>
          </div>
        </form>
      </Card>
    );
  }

  return (
    <Card id="import" className="block-form-card resume-card" aria-labelledby="import-heading">
      <details className="resume-import" open={open || read.status === "error" || undefined}>
        <summary>
          <h3 id="import-heading" className="sw-h3">
            Start from your resume
          </h3>
        </summary>
        <p className="sw-small sw-muted">
          We read your jobs, projects, education and skills into milestones you can check before
          adding. The file is read on our server and never stored or shared.
        </p>
        <form action={readAction} className="block-form">
          <div className="sw-field">
            <label htmlFor="resume" className="sw-field-label">
              Resume
            </label>
            <input
              id="resume"
              name="resume"
              type="file"
              required
              accept=".pdf,.docx,.txt,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain"
              className="photo-file"
              aria-describedby="resume-hint"
              aria-invalid={read.status === "error" ? true : undefined}
            />
            {read.status === "error" ? (
              <span id="resume-hint" className="sw-field-error" role="alert">
                {read.message}
              </span>
            ) : (
              <span id="resume-hint" className="sw-field-hint">
                PDF, Word (.docx) or text, up to 4 MB.
              </span>
            )}
          </div>
          <div>
            <Button type="submit" variant="secondary" disabled={reading}>
              {reading ? "Reading…" : "Read my resume"}
            </Button>
          </div>
        </form>
      </details>
    </Card>
  );
}
