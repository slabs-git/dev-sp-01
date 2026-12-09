import { Button, Checkbox, Input, Select } from "@samepath/ui";
import {
  REMOTE_LABEL,
  REMOTE_OPTIONS,
  SENIORITY_LABEL,
  SENIORITY_OPTIONS,
  type SearchParams,
} from "@samepath/search";
import { skillLabel } from "@samepath/members";

const SALARY = [
  { value: "", label: "Any salary" },
  ...[80, 100, 120, 150, 180, 200, 250].map((k) => ({ value: String(k * 1000), label: `$${k}K+` })),
];
const POSTED = [
  { value: "", label: "Any time" },
  { value: "1", label: "Past 24 hours" },
  { value: "7", label: "Past week" },
  { value: "30", label: "Past month" },
];
const SORT = [
  { value: "relevance", label: "Best match" },
  { value: "newest", label: "Newest" },
  { value: "salary", label: "Highest salary" },
];

/** A plain GET form: works without JavaScript, and the URL is the search state. */
export function SearchFilters({ params }: { params: SearchParams }) {
  const active =
    params.remote.length +
    params.seniority.length +
    (params.salary ? 1 : 0) +
    (params.paid ? 1 : 0) +
    (params.visa ? 1 : 0) +
    (params.posted ? 1 : 0) +
    (params.skills?.length ? 1 : 0);
  return (
    <form
      className="filters"
      action="/jobs"
      method="get"
      role="search"
      aria-label="Search and filter jobs"
    >
      <Input
        name="q"
        label="Role or skill"
        defaultValue={params.q}
        placeholder="e.g. remote senior data engineer, $150K+"
        autoComplete="off"
      />
      <Input
        name="l"
        label="Location"
        defaultValue={params.l}
        placeholder="City or remote"
        autoComplete="off"
      />
      {/* On phones the rest folds away so results come first, even with filters on: the chips
          above the results show (and remove) them. A checkbox and its label do the toggling, so
          it works without JavaScript; it has no name, so it never reaches the URL. */}
      <input type="checkbox" id="filters-more-toggle" className="filters-toggle" />
      <label htmlFor="filters-more-toggle" className="filters-toggle-label">
        {/* One inline box, so the label's flex gap can't swallow the space before the count. */}
        <span>
          More filters
          {active ? <span className="sw-numeric"> · {active} on</span> : null}
        </span>
      </label>
      <div className="filters-more">
        <Input
          name="skills"
          label="Skills"
          defaultValue={params.skills?.map(skillLabel).join(", ") ?? ""}
          placeholder="e.g. Python, Kubernetes"
          autoComplete="off"
        />
        <fieldset className="filters-group">
          <legend className="sw-field-label">Work arrangement</legend>
          {REMOTE_OPTIONS.map((r) => (
            <Checkbox
              key={r}
              name="remote"
              value={r}
              label={REMOTE_LABEL[r]}
              defaultChecked={params.remote.includes(r)}
            />
          ))}
        </fieldset>
        <Select
          name="salary"
          label="Minimum salary (USD a year)"
          options={SALARY}
          defaultValue={params.salary ? String(params.salary) : ""}
        />
        <Checkbox
          name="paid"
          value="1"
          label="Only jobs that list pay"
          defaultChecked={params.paid}
        />
        <Checkbox
          name="visa"
          value="1"
          label="Only jobs that sponsor visas"
          defaultChecked={params.visa}
        />
        <fieldset className="filters-group">
          <legend className="sw-field-label">Seniority</legend>
          {SENIORITY_OPTIONS.map((s) => (
            <Checkbox
              key={s}
              name="seniority"
              value={s}
              label={SENIORITY_LABEL[s]}
              defaultChecked={params.seniority.includes(s)}
            />
          ))}
        </fieldset>
        <Select name="posted" label="Posted" options={POSTED} defaultValue={params.posted ?? ""} />
        <Select
          name="sort"
          label="Sort by"
          options={SORT}
          defaultValue={params.sort ?? "relevance"}
        />
      </div>
      {params.company ? <input type="hidden" name="company" value={params.company} /> : null}
      {params.exact ? <input type="hidden" name="exact" value="1" /> : null}
      <Button type="submit" variant="primary" block>
        Update results
      </Button>
    </form>
  );
}
