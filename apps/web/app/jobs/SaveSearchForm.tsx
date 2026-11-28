import { saveSearchAction } from "./actions";

/** "Email me new jobs for this search": saves the search with an alert frequency. */
export function SaveSearchForm({ query }: { query: string }) {
  return (
    <form action={saveSearchAction} className="save-search" aria-label="Get alerts for this search">
      <input type="hidden" name="query" value={query} />
      <label htmlFor="alert-frequency" className="sw-small">
        Email me new jobs for this search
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
