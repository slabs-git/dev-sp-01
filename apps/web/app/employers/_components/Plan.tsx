import {
  CLOSE_WITH,
  CLOSE_WITH_LABEL,
  NEED_STATUS_LABEL,
  type NeedStatus,
  type Team,
} from "@samepath/planning";
import { Badge, Input, Select, type BadgeTone } from "@samepath/ui";

const TONE: Record<NeedStatus, BadgeTone> = {
  proposed: "neutral",
  confirmed: "ochre",
  funded: "terracotta",
  vetted: "fern",
  in_recruiting: "fern",
  filled: "fern",
  withdrawn: "neutral",
};

export function NeedBadge({ status }: { status: NeedStatus }) {
  return <Badge tone={TONE[status]}>{NEED_STATUS_LABEL[status]}</Badge>;
}

/** The steps a need moves through, with the current one marked. */
export function NeedSteps({ status }: { status: NeedStatus }) {
  const steps: NeedStatus[] = [
    "proposed",
    "confirmed",
    "funded",
    "vetted",
    "in_recruiting",
    "filled",
  ];
  const at = steps.indexOf(status);
  return (
    <ol className="need-steps" aria-label="Where this need is">
      {steps.map((s, i) => (
        <li
          key={s}
          className={i < at ? "is-done" : i === at ? "is-current" : undefined}
          aria-current={i === at ? "step" : undefined}
        >
          {NEED_STATUS_LABEL[s].replace(", ready for recruiting", "")}
        </li>
      ))}
    </ol>
  );
}

export const LEVEL_OPTIONS = [
  { value: "unknown", label: "Any level" },
  { value: "entry", label: "Entry" },
  { value: "mid", label: "Mid" },
  { value: "senior", label: "Senior" },
  { value: "staff", label: "Staff" },
  { value: "principal", label: "Principal" },
  { value: "manager", label: "Manager" },
  { value: "director", label: "Director" },
  { value: "executive", label: "Executive" },
];

export const usd = (n: number | null) =>
  n === null ? "–" : `$${Math.round(n).toLocaleString("en-US")}`;
export const fte = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 2 });
export const monthLabel = (m: string) =>
  new Date(`${m.slice(0, 7)}-01T00:00:00Z`).toLocaleDateString("en-US", {
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
export const dayLabel = (d: string | Date) =>
  (typeof d === "string" ? new Date(`${d}T00:00:00Z`) : d).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });

type Values = Partial<Record<string, string | undefined>>;

/** The fields of a staffing need, for stating a new one or adjusting one. */
export function NeedFields({
  teams,
  values,
  err,
  lockTeam = false,
}: {
  teams: Pick<Team, "id" | "name">[];
  values: Values;
  err: (field: string) => string | undefined;
  lockTeam?: boolean;
}) {
  return (
    <>
      <div className="form-row">
        {lockTeam ? (
          <input type="hidden" name="teamId" value={values.teamId ?? ""} />
        ) : (
          <Select
            name="teamId"
            label="Team"
            required
            defaultValue={values.teamId ?? teams[0]?.id}
            options={teams.map((t) => ({ value: t.id, label: t.name }))}
            error={err("teamId")}
          />
        )}
        <Input
          name="roleFamily"
          label="Role family"
          required
          maxLength={60}
          defaultValue={values.roleFamily}
          hint="Support, Claims, Field Technician, Engineering"
          error={err("roleFamily")}
        />
      </div>
      <div className="form-row">
        <Input
          name="title"
          label="Role title"
          required
          maxLength={120}
          defaultValue={values.title}
          error={err("title")}
        />
        <Select
          name="level"
          label="Level"
          defaultValue={values.level ?? "unknown"}
          options={LEVEL_OPTIONS}
        />
      </div>
      <Input
        name="skills"
        label="Skills"
        defaultValue={values.skills}
        hint="Separate with commas. These drive candidate matching and the supply count."
        error={err("skills")}
      />
      <div className="form-row">
        <Input
          name="fte"
          label="FTE"
          required
          inputMode="decimal"
          defaultValue={values.fte ?? "1"}
          hint="1 is one full-time person"
          error={err("fte")}
        />
        <Input
          name="neededBy"
          label="Needed by"
          type="date"
          required
          defaultValue={values.neededBy}
          error={err("neededBy")}
        />
        <Select
          name="closeWith"
          label="Close the gap with"
          defaultValue={values.closeWith ?? "hire"}
          options={CLOSE_WITH.map((c) => ({ value: c, label: CLOSE_WITH_LABEL[c] }))}
        />
      </div>
      <div className="form-row">
        <Input
          name="location"
          label="Location"
          maxLength={80}
          defaultValue={values.location}
          error={err("location")}
        />
        <Select
          name="remoteType"
          label="Work arrangement"
          defaultValue={values.remoteType ?? "unknown"}
          options={[
            { value: "unknown", label: "Not decided" },
            { value: "onsite", label: "On-site" },
            { value: "hybrid", label: "Hybrid" },
            { value: "remote", label: "Remote" },
          ]}
        />
      </div>
      <fieldset className="filters-group">
        <legend className="sw-field-label">Pay range in USD per year (optional)</legend>
        <div className="form-row">
          <Input
            name="salaryMin"
            label="Minimum"
            inputMode="numeric"
            defaultValue={values.salaryMin}
            error={err("salaryMin")}
          />
          <Input
            name="salaryMax"
            label="Maximum"
            inputMode="numeric"
            defaultValue={values.salaryMax}
            error={err("salaryMax")}
          />
        </div>
      </fieldset>
      <div className="sw-field">
        <label htmlFor="reason" className="sw-field-label">
          Why the team needs it
        </label>
        <textarea
          id="reason"
          name="reason"
          className="sw-input textarea"
          rows={3}
          maxLength={1000}
          defaultValue={values.reason}
          aria-describedby="reason-hint"
        />
        <span id="reason-hint" className="sw-field-hint">
          The work behind it: volume, a project, a backfill. Finance and recruiting both see this.
        </span>
      </div>
    </>
  );
}
