import { toggleSaveJob } from "../jobs/actions";

/**
 * Save / Saved toggle. A real form, so it works without JavaScript; signed-out people are sent to
 * sign in and come back to `back`.
 */
export function SaveJobButton({
  jobId,
  saved,
  back,
  title,
  size = "sm",
}: {
  jobId: string;
  saved: boolean;
  back: string;
  title: string;
  size?: "sm" | "md";
}) {
  return (
    <form action={toggleSaveJob} className="save-job-form">
      <input type="hidden" name="jobId" value={jobId} />
      <input type="hidden" name="saved" value={saved ? "1" : "0"} />
      <input type="hidden" name="back" value={back} />
      <button
        type="submit"
        className={`sw-btn ${saved ? "sw-btn-secondary" : "sw-btn-quiet"} sw-btn-${size}`}
        aria-pressed={saved}
        aria-label={saved ? `Saved: ${title}. Remove from saved` : `Save ${title}`}
      >
        <svg
          width="16"
          height="16"
          viewBox="0 0 24 24"
          fill={saved ? "currentColor" : "none"}
          stroke="currentColor"
          strokeWidth="1.75"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z" />
        </svg>
        {saved ? "Saved" : "Save"}
      </button>
    </form>
  );
}
