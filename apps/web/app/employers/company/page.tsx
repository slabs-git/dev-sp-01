import type { Metadata } from "next";
import Link from "next/link";
import { ABOUT_MAX, companyFacts } from "@samepath/employers";
import { Button } from "@samepath/ui";
import { db } from "@/lib/db";
import { requireManager } from "@/lib/employer";
import { companyPath } from "@/lib/urls";
import { saveAboutAction } from "../actions";
import { EmployerNav } from "../_components/EmployerNav";
import { CompanyFactsList } from "@/app/companies/[domain]/CompanyFacts";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Company page", robots: { index: false } };

type Props = { searchParams: Promise<{ company?: string; done?: string; error?: string }> };

export default async function CompanyPageSettings({ searchParams }: Props) {
  const sp = await searchParams;
  const { membership } = await requireManager(sp.company, "/employers/company");
  const facts = await companyFacts(db(), membership.companyId);
  return (
    <div className="sw-container control">
      <EmployerNav companyId={membership.companyId} current="company" role={membership.role} />
      <header className="control-head">
        <div>
          <h1 className="sw-h1">Company page</h1>
          <p className="sw-muted team-lede">
            What job seekers see about {membership.name}. You write the description; everything else
            is measured from how you hire on samepath, so it can’t be dressed up.
          </p>
        </div>
        <Link href={companyPath(membership.domain)} className="sw-btn sw-btn-secondary sw-btn-md">
          View the page
        </Link>
      </header>
      {sp.done ? (
        <p className="notice" role="status">
          Saved. It’s on your company page now.
        </p>
      ) : null}
      <div className="control-cols">
        <form action={saveAboutAction} className="control-main note-form about-form">
          <input type="hidden" name="companyId" value={membership.companyId} />
          <label htmlFor="about" className="sw-field-label">
            About {membership.name}
          </label>
          <textarea
            id="about"
            name="about"
            className="sw-input textarea"
            rows={8}
            maxLength={ABOUT_MAX}
            defaultValue={facts.about ?? ""}
            aria-describedby="about-hint"
            aria-invalid={sp.error ? true : undefined}
          />
          <p id="about-hint" className="sw-small sw-muted">
            A few plain sentences: what you build, who for, and what it’s like to work there. Up to{" "}
            {ABOUT_MAX.toLocaleString("en-US")} characters, no links.
          </p>
          {sp.error ? (
            <p className="sw-field-error" role="alert">
              {sp.error}
            </p>
          ) : null}
          <div>
            <Button type="submit" variant="primary" size="sm">
              Save
            </Button>
          </div>
        </form>
        <aside className="control-aside">
          <section className="side-panel" aria-labelledby="facts-h">
            <h2 id="facts-h" className="side-title">
              Measured for you
            </h2>
            <CompanyFactsList facts={facts} showEmpty />
          </section>
        </aside>
      </div>
    </div>
  );
}
