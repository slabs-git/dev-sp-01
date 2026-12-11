import { WORK_TYPE_LABEL, WORK_TYPE_TEMPLATES, WORK_TYPES } from "@samepath/core";
import { Button, Input, Select } from "@samepath/ui";
import { saveForecastAction } from "../plan-actions";

type Values = Partial<Record<string, string | undefined>>;

/** The drivers of a work forecast. Defaults come from the work type's template. */
export function ForecastForm({
  companyId,
  teams,
  values,
  err,
  forecastId,
}: {
  companyId: string;
  teams: { id: string; name: string }[];
  values: Values;
  err: (field: string) => string | undefined;
  forecastId?: string;
}) {
  const type = (WORK_TYPES as string[]).includes(values.workType ?? "")
    ? (values.workType as keyof typeof WORK_TYPE_TEMPLATES)
    : "back_office";
  const t = WORK_TYPE_TEMPLATES[type];
  return (
    <form action={saveForecastAction} className="block-form">
      <input type="hidden" name="companyId" value={companyId} />
      {forecastId ? <input type="hidden" name="forecastId" value={forecastId} /> : null}
      <div className="form-row">
        <Input
          name="name"
          label="Forecast name"
          required
          maxLength={80}
          defaultValue={values.name}
          error={err("name")}
        />
        <Select
          name="teamId"
          label="Team"
          defaultValue={values.teamId ?? teams[0]?.id}
          options={teams.map((x) => ({ value: x.id, label: x.name }))}
          error={err("teamId")}
        />
      </div>
      <div className="form-row">
        <Select
          name="workType"
          label="Kind of work"
          defaultValue={type}
          options={WORK_TYPES.map((w) => ({ value: w, label: WORK_TYPE_LABEL[w] }))}
          hint="Contact center, back office, field service or project work all use the same maths."
        />
        <Input
          name="driver"
          label="What is counted"
          required
          maxLength={40}
          defaultValue={values.driver ?? t.driver}
          hint="Calls, claims, site visits, story points"
          error={err("driver")}
        />
        <Input
          name="roleFamily"
          label="Role family doing the work"
          required
          maxLength={60}
          defaultValue={values.roleFamily}
          error={err("roleFamily")}
        />
      </div>
      <div className="form-row">
        <Input
          name="hoursPerUnit"
          label="Hours per unit"
          required
          inputMode="decimal"
          defaultValue={values.hoursPerUnit ?? String(t.hoursPerUnit)}
          error={err("hoursPerUnit")}
        />
        <Input
          name="shrinkage"
          label="Shrinkage %"
          required
          inputMode="decimal"
          defaultValue={values.shrinkage ?? String(t.shrinkage * 100)}
          hint="PTO, training, meetings, ramp"
          error={err("shrinkage")}
        />
        <Input
          name="paidHours"
          label="Paid hours per FTE a month"
          required
          inputMode="numeric"
          defaultValue={values.paidHours ?? String(t.paidHours)}
          error={err("paidHours")}
        />
      </div>
      <div className="sw-field">
        <label htmlFor="periods" className="sw-field-label">
          Volume by month
        </label>
        <textarea
          id="periods"
          name="periods"
          className="sw-input textarea"
          rows={6}
          defaultValue={values.periods}
          placeholder={"2027-01, 2000\n2027-02, 2400\n2027-03, 2600"}
          aria-describedby="periods-hint"
          aria-invalid={err("periods") ? true : undefined}
        />
        {err("periods") ? (
          <span id="periods-hint" className="sw-field-error">
            {err("periods")}
          </span>
        ) : (
          <span id="periods-hint" className="sw-field-hint">
            One month a line: month, volume. Add a third number for the FTE you actually needed, to
            track forecast accuracy. Paste from a WFM export.
          </span>
        )}
      </div>
      <div>
        <Button type="submit" variant="primary">
          {forecastId ? "Save forecast" : "Create forecast"}
        </Button>
      </div>
    </form>
  );
}
