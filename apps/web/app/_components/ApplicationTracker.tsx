import { APPLICATION_STAGES, STAGE_LABEL, type ApplicationStatus } from "@samepath/members";
import Link from "next/link";
import {
  markAppliedAction,
  removeApplicationAction,
  updateApplicationAction,
} from "../saved/application-actions";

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
  back,
  status,
  clicked,
}: {
  jobId: string;
  title: string;
  back: string;
  status: ApplicationStatus | undefined;
  clicked: boolean;
}) {
  if (status)
    return (
      <section className="app-tracker" aria-label="Your application">
        <p className="sw-small">
          You applied {dateFmt.format(status.appliedAt)}.{" "}
          <Link href="/saved?tab=applications">All applications</Link>
        </p>
        <StageForm jobId={jobId} stage={status.stage} back={back} title={title} />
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
