import { Button } from "@samepath/ui";
import { reportJobAction } from "../jobs/report-actions";

const REASONS = [
  { value: "scam", label: "It looks like a scam or isn’t a real job" },
  { value: "closed", label: "The job is already closed" },
  { value: "wrong_pay", label: "The pay shown is wrong" },
  { value: "duplicate", label: "It’s a duplicate" },
  { value: "discriminatory", label: "It’s discriminatory" },
  { value: "other", label: "Something else" },
];

const STATUS: Record<string, string> = {
  sent: "Thanks. We review every report, usually within a day.",
  throttled: "You’ve sent a lot of reports recently. Try again in an hour.",
  invalid: "Choose a reason for the report.",
};

/** The report form: a disclosure at the foot of the job page, open after a submission. */
export function ReportJob({
  jobId,
  back,
  status,
}: {
  jobId: string;
  back: string;
  status?: string | undefined;
}) {
  return (
    <details id="report" className="report-job" open={!!status}>
      <summary>Report this job</summary>
      {status && STATUS[status] ? (
        <p
          className={status === "sent" ? "notice" : "sw-field-error"}
          role={status === "sent" ? "status" : "alert"}
        >
          {STATUS[status]}
        </p>
      ) : null}
      {status === "sent" ? null : (
        <form action={reportJobAction} className="report-form">
          <input type="hidden" name="jobId" value={jobId} />
          <input type="hidden" name="back" value={back} />
          <fieldset className="filters-group">
            <legend className="sw-field-label">What’s wrong with this listing?</legend>
            {REASONS.map((r) => (
              <label key={r.value} className="sw-check">
                <input type="radio" name="reason" value={r.value} required />
                <span>{r.label}</span>
              </label>
            ))}
          </fieldset>
          <div className="sw-field">
            <label htmlFor="report-details" className="sw-field-label">
              Details (optional)
            </label>
            <textarea
              id="report-details"
              name="details"
              className="sw-input textarea"
              rows={3}
              maxLength={1000}
            />
          </div>
          <div>
            <Button type="submit" size="sm">
              Send report
            </Button>
          </div>
        </form>
      )}
    </details>
  );
}
