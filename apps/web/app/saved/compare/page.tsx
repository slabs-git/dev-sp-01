import type { Metadata } from "next";
import { formatPosted, formatSalary, REMOTE_LABEL, SENIORITY_LABEL } from "@samepath/search";
import {
  getProfile,
  listSavedJobs,
  MAX_COMPARE,
  parseCompareIds,
  roleFit,
  roleSkills,
  savedJobTexts,
  skillLabel,
  skillsInText,
} from "@samepath/members";
import { companySizeLabel, companyStageLabel, htmlToText } from "@samepath/core";
import { EmptyState } from "@samepath/ui";
import Link from "next/link";
import { db } from "@/lib/db";
import { requireUserId } from "@/lib/session";
import { companyPath, jobPath } from "@/lib/urls";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Compare saved jobs", robots: { index: false } };

type Props = { searchParams: Promise<{ id?: string | string[] }> };

const NONE = "—";

/** Saved jobs side by side: pay, place, company, and which of each role's skills you have. */
export default async function ComparePage({ searchParams }: Props) {
  const sp = await searchParams;
  const ids = parseCompareIds(sp.id);
  const next = ids.length ? `/saved/compare?${ids.map((i) => `id=${i}`).join("&")}` : "/saved";
  const userId = await requireUserId(next);
  const [saved, texts, profile] = await Promise.all([
    listSavedJobs(db(), userId),
    savedJobTexts(db(), userId, ids),
    getProfile(db(), userId),
  ]);
  const byId = new Map(saved.map((j) => [j.id, j]));
  const picked = ids.flatMap((id) => {
    const job = byId.get(id);
    return job && !job.closedAt ? [job] : [];
  });

  if (picked.length < 2) {
    return (
      <div className="sw-container saved-compare">
        <header className="page-head">
          <h1 className="sw-h1">Compare saved jobs</h1>
        </header>
        <EmptyState
          title="Pick two or three saved jobs"
          action={<Link href="/saved">Back to saved jobs</Link>}
        >
          Tick Compare on two or three open jobs you saved, then choose Compare selected.
        </EmptyState>
      </div>
    );
  }

  const hasSkills = profile.blocks.some((b) => b.skills.length > 0);
  const fits = picked.map((job) => {
    const t = texts.get(job.id);
    const wanted = t ? roleSkills(t.mustHaveSkills, skillsInText(htmlToText(t.text))) : [];
    return roleFit(wanted, profile);
  });
  const skillList = (skills: string[]) =>
    skills.length ? skills.map(skillLabel).join(", ") : NONE;

  const rows: { label: string; cells: React.ReactNode[] }[] = [
    {
      label: "Company",
      cells: picked.map((j) => (
        <Link key={j.id} href={companyPath(j.companyDomain)}>
          {j.companyName}
        </Link>
      )),
    },
    { label: "Location", cells: picked.map((j) => j.location || NONE) },
    { label: "Work arrangement", cells: picked.map((j) => REMOTE_LABEL[j.remoteType] ?? NONE) },
    { label: "Level", cells: picked.map((j) => SENIORITY_LABEL[j.seniority] ?? NONE) },
    {
      label: "Pay",
      cells: picked.map(
        (j) =>
          formatSalary(j.salaryMin, j.salaryMax, j.salaryCurrency, j.salaryPeriod) ?? "Not listed",
      ),
    },
    { label: "Posted", cells: picked.map((j) => formatPosted(j.postedAt) ?? NONE) },
    {
      label: "Company size",
      cells: picked.map((j) => (j.companySize ? companySizeLabel(j.companySize) : NONE)),
    },
    {
      label: "Company stage",
      cells: picked.map((j) => (j.companyStage ? companyStageLabel(j.companyStage) : NONE)),
    },
    {
      label: "Skills you have",
      cells: fits.map((f) =>
        f.wanted.length ? (
          <>
            <span className="sw-numeric compare-count">
              {f.matched.length} of {f.wanted.length}
            </span>
            <span className="compare-skills">{skillList(f.matched)}</span>
          </>
        ) : (
          "No skills listed"
        ),
      ),
    },
    {
      label: "Skills to pick up",
      cells: fits.map((f) => (f.wanted.length ? skillList(f.missing) : NONE)),
    },
  ];

  return (
    <div className="sw-container saved-compare">
      <header className="page-head">
        <h1 className="sw-h1">Compare saved jobs</h1>
      </header>
      {hasSkills ? null : (
        <p className="sw-muted">
          <Link href="/profile#add-block">Add a milestone with skills</Link> to see which of each
          role’s skills you already have.
        </p>
      )}
      <div className="compare-scroll">
        <table className="data-table compare-table">
          <caption className="sw-visually-hidden">{picked.length} saved jobs, side by side</caption>
          <thead>
            <tr>
              <td />
              {picked.map((j) => (
                <th key={j.id} scope="col">
                  <Link href={jobPath(j)}>{j.title}</Link>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.label}>
                <th scope="row">{r.label}</th>
                {r.cells.map((c, i) => (
                  <td key={picked[i]?.id ?? i}>{c}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="sw-small sw-muted">
        Compares up to {MAX_COMPARE} open jobs. <Link href="/saved">Back to saved jobs</Link>
      </p>
    </div>
  );
}
