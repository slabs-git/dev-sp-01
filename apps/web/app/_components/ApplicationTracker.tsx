import {
  APPLICATION_STAGES,
  followUpDue,
  MAX_NOTE_LENGTH,
  STAGE_LABEL,
  type ApplicationStatus,
} from "@samepath/members";
import Link from "next/link";
import {
  markAppliedAction,
  removeApplicationAction,
  saveApplicationNoteAction,
  updateApplicationAction,
} from "../saved/application-actions";
import { FollowUp } from "./FollowUp";
import "./application-note.css";

const dateFmt = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric" });

/** A stage picker for one tracked job. A real form, so it works without JavaScript. */
export function StageForm({
  jobId,
  stage,
  back,
  title,
}: {
  jobId: string;
  stage: ApplicationStatus["stage"];
  back: string;
  title: string;
}) {
  const id = `stage-${jobId}`;
  return (
    <form action={updateApplicationAction} className="stage-form">
      <input type="hidden" name="jobId" value={jobId} />
      <input type="hidden" name="back" value={back} />
      <label htmlFor={id} className="sw-visually-hidden">
        Application stage for {title}
      </label>
      <select id={id} name="stage" className="sw-select" defaultValue={stage}>
        {APPLICATION_STAGES.map((s) => (
          <option key={s} value={s}>
            {STAGE_LABEL[s]}
          </option>
        ))}
      </select>
      <button type="submit" className="sw-btn sw-btn-secondary sw-btn-sm">
        Update
      </button>
    </form>
  );
}

/**
 * A private note on one tracked application: who you spoke to, what's next. Shown as text once
 * written, with the form folded away until you choose to edit it. Works without JavaScript.
 */
export function ApplicationNoteForm({
  jobId,
  note,
  back,
  title,
}: {
  jobId: string;
  note: string | null;
  back: string;
  title: string;
}) {
  const id = `note-${jobId}`;
  return (
    <div className="app-note">
      {note ? (
        <p className="app-note-text sw-small">
          <span className="sw-visually-hidden">Your note: </span>
          {note}
        </p>
      ) : null}
      <details className="app-note-edit">
        <summary className="sw-small">{note ? "Edit note" : "Add a private note"}</summary>
        <form action={saveApplicationNoteAction} className="app-note-form">
          <input type="hidden" name="jobId" value={jobId} />
          <input type="hidden" name="back" value={back} />
          <label htmlFor={id} className="sw-field-label">
            Note for {title}
          </label>
          <textarea
            id={id}
            name="note"
            className="sw-input textarea"
            rows={3}
            maxLength={MAX_NOTE_LENGTH}
            defaultValue={note ?? ""}
            placeholder="Who you spoke to, what they asked, what happens next"
            aria-describedby={`${id}-hint`}
          />
          <p id={`${id}-hint`} className="sw-small sw-muted">
            Only you can see this. Leave it empty and save to clear it.
          </p>
          <div className="app-note-actions">
            <button type="submit" className="sw-btn sw-btn-secondary sw-btn-sm">
              Save note
            </button>
          </div>
        </form>
      </details>
    </div>
  );
}

/** "I applied" button. Signed-out people are sent to sign in and come back to `back`. */
export function MarkAppliedButton({
  jobId,
  back,
  title,
  label = "I applied",
  variant = "quiet",
}: {
  jobId: string;
  back: string;
  title: string;
  label?: string;
  variant?: "quiet" | "secondary";
}) {
  return (
    <form action={markAppliedAction} className="save-job-form">
      <input type="hidden" name="jobId" value={jobId} />
      <input type="hidden" name="back" value={back} />
      <button
        type="submit"
        className={`sw-btn sw-btn-${variant} sw-btn-sm`}
        aria-label={`${label}: track ${title}`}
      >
        {label}
      </button>
    </form>
  );
}

export function RemoveApplicationButton({
  jobId,
  back,
  title,
}: {
  jobId: string;
  back: string;
  title: string;
}) {
  return (
    <form action={removeApplicationAction}>
      <input type="hidden" name="jobId" value={jobId} />
      <input type="hidden" name="back" value={back} />
      <button
        type="submit"
        className="sw-btn sw-btn-quiet sw-btn-sm"
        aria-label={`Stop tracking ${title}`}
      >
        Stop tracking
      </button>
    </form>
  );
}

/**
 * The job page's tracker box: a stage picker once the job is tracked; otherwise "Did you apply?"
 * after a recent Apply click, or a plain "I applied" button.
 */
export function ApplicationTracker({
  jobId,
  title,
  companyName,
  back,
  status,
  clicked,
}: {
  jobId: string;
  title: string;
  companyName: string;
  back: string;
  status: ApplicationStatus | undefined;
  clicked: boolean;
}) {
  const due = status ? followUpDue(status) : null;
  if (status)
    return (
      <section className="app-tracker" aria-label="Your application">
        <p className="sw-small">
          You applied {dateFmt.format(status.appliedAt)}.{" "}
          <Link href="/saved?tab=applications">All applications</Link>
        </p>
        <StageForm jobId={jobId} stage={status.stage} back={back} title={title} />
        {due !== null ? (
          <FollowUp days={due} job={{ title, companyName, appliedAt: status.appliedAt }} />
        ) : null}
        <ApplicationNoteForm jobId={jobId} note={status.note} back={back} title={title} />
      </section>
    );
  return (
    <section className="app-tracker" aria-label="Track your application">
      <p className="sw-small sw-muted">
        {clicked
          ? "Did you apply? Track it here and follow it through interviews."
          : "Applied already? Track it with your other applications."}
      </p>
      <MarkAppliedButton
        jobId={jobId}
        back={back}
        title={title}
        label={clicked ? "Yes, I applied" : "I applied"}
        variant={clicked ? "secondary" : "quiet"}
      />
    </section>
  );
}
