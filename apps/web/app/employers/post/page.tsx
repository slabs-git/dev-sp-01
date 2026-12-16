import type { Metadata } from "next";
import { Button, Card, Input, Select } from "@samepath/ui";
import Link from "next/link";
import { getNeed, planningAccess } from "@samepath/planning";
import { db } from "@/lib/db";
import { requireManager } from "@/lib/employer";
import { postJobAction } from "../actions";
import { MustHaveField } from "../_components/MustHaveField";

/** A draft description from a vetted need, for the recruiter to finish. */
const draftFromNeed = (n: {
  title: string;
  teamName: string;
  skills: string[];
  reason: string | null;
}) =>
  [
    `${n.teamName} is hiring a ${n.title}.`,
    n.reason ? `Why we’re hiring: ${n.reason}` : "",
    "What you’ll do:\n- \n- \n- ",
    n.skills.length ? `What you’ll need:\n${n.skills.map((s) => `- ${s}`).join("\n")}` : "",
  ]
    .filter(Boolean)
    .join("\n\n");

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Post a job", robots: { index: false } };

type Props = { searchParams: Promise<Record<string, string | undefined>> };

export default async function PostJobPage({ searchParams }: Props) {
  const sp = await searchParams;
  const { membership, userId } = await requireManager(sp.company, "/employers/post");
  const access = sp.need ? await planningAccess(db(), userId, membership.companyId) : null;
  const need = access && sp.need ? await getNeed(db(), access, sp.need) : null;
  const fromNeed =
    need && (need.status === "vetted" || need.status === "in_recruiting") ? need : null;
  if (fromNeed) {
    sp.title ??= fromNeed.title;
    sp.location ??= fromNeed.location ?? undefined;
    if (fromNeed.remoteType !== "unknown") sp.remoteType ??= fromNeed.remoteType;
    if (fromNeed.salaryMin) sp.salaryMin ??= String(fromNeed.salaryMin);
    if (fromNeed.salaryMax) sp.salaryMax ??= String(fromNeed.salaryMax);
    if (fromNeed.closeWith === "contractor") sp.employmentType ??= "contract";
  }
  const err = (field: string) => (sp.error && sp.field === field ? sp.error : undefined);
  const generalError =
    sp.error &&
    ![
      "title",
      "location",
      "salaryMin",
      "salaryMax",
      "description",
      "applyUrl",
      "mustHaveSkills",
    ].includes(sp.field ?? "")
      ? sp.error
      : undefined;

  return (
    <div className="sw-container">
      <header className="page-head">
        <p className="sw-label">{membership.name}</p>
        <h1 className="sw-h1">Post a job</h1>
        <p>
          Free during launch. We check every direct post within one business day before it goes
          live.
        </p>
        {fromNeed ? (
          <p className="notice" role="status">
            Filled in from the vetted need “{fromNeed.title}” ({fromNeed.teamName}). Once posted,
            the role is linked to the need and the team’s managers can review candidates.
          </p>
        ) : null}
      </header>
      <Card className="post-card">
        {generalError ? (
          <p className="sw-field-error" role="alert">
            {generalError}
          </p>
        ) : null}
        <form action={postJobAction} className="block-form">
          <input type="hidden" name="companyId" value={membership.companyId} />
          {fromNeed ? <input type="hidden" name="needId" value={fromNeed.id} /> : null}
          <Input
            name="title"
            label="Job title"
            required
            maxLength={120}
            defaultValue={sp.title}
            error={err("title")}
          />
          <div className="form-row">
            <Input
              name="location"
              label="Location"
              required
              defaultValue={sp.location}
              hint="City, or Remote (US)"
              error={err("location")}
            />
            <Select
              name="remoteType"
              label="Work arrangement"
              defaultValue={sp.remoteType ?? "hybrid"}
              options={[
                { value: "hybrid", label: "Hybrid" },
                { value: "remote", label: "Remote" },
                { value: "onsite", label: "On-site" },
              ]}
            />
            <Select
              name="employmentType"
              label="Type"
              defaultValue={sp.employmentType ?? "full_time"}
              options={[
                { value: "full_time", label: "Full-time" },
                { value: "part_time", label: "Part-time" },
                { value: "contract", label: "Contract" },
                { value: "internship", label: "Internship" },
                { value: "temporary", label: "Temporary" },
              ]}
            />
          </div>
          <fieldset className="filters-group">
            <legend className="sw-field-label">Salary range in USD (required)</legend>
            <div className="form-row">
              <Input
                name="salaryMin"
                label="Minimum"
                required
                inputMode="numeric"
                defaultValue={sp.salaryMin}
                error={err("salaryMin")}
              />
              <Input
                name="salaryMax"
                label="Maximum"
                required
                inputMode="numeric"
                defaultValue={sp.salaryMax}
                error={err("salaryMax")}
              />
              <Select
                name="salaryPeriod"
                label="Per"
                defaultValue={sp.salaryPeriod ?? "year"}
                options={[
                  { value: "year", label: "Year" },
                  { value: "hour", label: "Hour" },
                ]}
              />
            </div>
            <p className="sw-field-hint">
              Every direct post shows its pay. It keeps you compliant with pay-transparency laws,
              and it’s why people search here.
            </p>
          </fieldset>
          <div className="sw-field">
            <label htmlFor="description" className="sw-field-label">
              Description
            </label>
            <textarea
              id="description"
              name="description"
              className="sw-input textarea post-description"
              rows={10}
              required
              minLength={200}
              defaultValue={fromNeed ? draftFromNeed(fromNeed) : undefined}
              aria-describedby="description-hint"
              aria-invalid={err("description") ? true : undefined}
            />
            {err("description") ? (
              <span id="description-hint" className="sw-field-error">
                {err("description")}
              </span>
            ) : (
              <span id="description-hint" className="sw-field-hint">
                What the role is, what the person will do, and what they need. Blank lines start
                paragraphs; lines starting with “- ” become bullets.
              </span>
            )}
          </div>
          <MustHaveField
            defaultValue={sp.mustHaveSkills ?? fromNeed?.skills.slice(0, 5).join(", ")}
            error={err("mustHaveSkills")}
          />
          <fieldset className="sw-field apply-method">
            <legend className="sw-field-label">How people apply</legend>
            <label className="apply-option" htmlFor="apply-samepath">
              <input
                id="apply-samepath"
                type="radio"
                name="applyMethod"
                value="samepath"
                defaultChecked={(sp.applyMethod ?? "samepath") === "samepath"}
              />
              <span className="apply-option-title">On samepath</span>
              <span className="sw-small sw-muted apply-option-body">
                One click with their profile. Applicants land in your pipeline at “Applied”, and you
                move them through screening, interviews and offer here.
              </span>
            </label>
            <label className="apply-option" htmlFor="apply-link">
              <input
                id="apply-link"
                type="radio"
                name="applyMethod"
                value="link"
                defaultChecked={sp.applyMethod === "link"}
              />
              <span className="apply-option-title">On your own site</span>
              <span className="sw-small sw-muted apply-option-body">
                We send them to your careers page or hiring system.
              </span>
            </label>
          </fieldset>
          <div className="apply-url">
            <Input
              name="applyUrl"
              type="url"
              label="Where people apply"
              placeholder="https://"
              defaultValue={sp.applyUrl}
              hint="Only when they apply on your own site: your careers page or hiring system."
              error={err("applyUrl")}
            />
          </div>
          <div className="sw-row">
            <Button type="submit" variant="primary">
              Submit for review
            </Button>
            <Link href={`/employers/dashboard?company=${membership.companyId}`}>Cancel</Link>
          </div>
        </form>
      </Card>
    </div>
  );
}
