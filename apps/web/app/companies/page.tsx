import type { Metadata } from "next";
import { listCompanies } from "@samepath/search";
import Link from "next/link";
import { db } from "@/lib/db";
import { companyPath } from "@/lib/urls";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Companies hiring",
  description:
    "Tech companies with open roles on samepath, listed straight from their own hiring systems.",
  alternates: { canonical: "/companies" },
};

export default async function CompaniesPage() {
  const companies = await listCompanies(db());
  return (
    <div className="sw-container">
      <header className="page-head">
        <h1 className="sw-h1">Companies hiring</h1>
        <p>
          Every company here lists its roles through its own hiring system, so what you see is
          what’s open today.
        </p>
      </header>
      <ul className="company-grid">
        {companies.map((c) => (
          <li key={c.domain}>
            <Link href={companyPath(c.domain)} className="company-tile">
              <span className="sw-h3">{c.name}</span>
              <span className="sw-small sw-muted">
                <span className="sw-numeric">{c.openJobs.toLocaleString("en-US")}</span> open{" "}
                {c.openJobs === 1 ? "role" : "roles"}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
