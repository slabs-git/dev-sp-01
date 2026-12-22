import { followUpNote } from "@samepath/members";
import { CopyText } from "./CopyText";
import "./application-note.css";

/**
 * A nudge on an application that has sat at Applied for a week or more: a short check-in the
 * person can copy into an email to the employer. Folded away until opened; nothing is sent.
 */
export function FollowUp({
  days,
  job,
}: {
  days: number;
  job: { title: string; companyName: string; appliedAt: Date };
}) {
  const note = followUpNote(job);
  return (
    <details className="app-note-edit follow-up">
      <summary className="sw-small">No word in {days} days. Send a short check-in?</summary>
      <div className="app-note-form">
        <p className="app-note-text sw-small">{note}</p>
        <p className="sw-small sw-muted">
          Copy it into an email to the recruiter or the hiring team. A reply often comes within a
          few days.
        </p>
        <div className="app-note-actions">
          <CopyText text={note} label={`Copy check-in note for ${job.title}`} />
        </div>
      </div>
    </details>
  );
}
