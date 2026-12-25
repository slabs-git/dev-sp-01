import { saveSearchAction } from "./actions";

/**
 * "Email me new jobs for this search": saves the search with an alert frequency. Company pages
 * reuse it with `?company=<domain>` and their own wording.
 */
export function SaveSearchForm({
  query,
  label = "Email me new jobs for this search",
  formLabel = "Get alerts for this search",
  className,
}: {
  query: string;
  label?: string;
  formLabel?: string;
  className?: string;
}) {
  return (
    <form
      action={saveSearchAction}
      className={className ? `save-search ${className}` : "save-search"}
      aria-label={formLabel}
    >
      <input type="hidden" name="query" value={query} />
      <label htmlFor="alert-frequency" className="sw-small">
        {label}
      </label>
      <select
        id="alert-frequency"
        name="frequency"
        className="sw-select save-search-select"
        defaultValue="weekly"
      >
        <option value="daily">Daily</option>
        <option value="weekly">Weekly</option>
      </select>
      <button type="submit" className="sw-btn sw-btn-secondary sw-btn-sm">
        Save search
      </button>
    </form>
  );
}
