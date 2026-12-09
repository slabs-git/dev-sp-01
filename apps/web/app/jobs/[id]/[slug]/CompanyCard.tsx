import { Card } from "@samepath/ui";
import type { CompanyListing } from "@samepath/search";
import Link from "next/link";
import { companyPath } from "@/lib/urls";
import { CompanyMark } from "../../../_components/CompanyMark";

/** The hiring company at a glance, beside the job (Wellfound and Otta put this on every role). */
export function CompanyCard({ company }: { company: CompanyListing }) {
  const payShare = company.openJobs ? Math.round((company.withPay / company.openJobs) * 100) : 0;
  return (
    <Card className="company-card">
      <div className="company-card-head">
        <CompanyMark name={company.name} domain={company.domain} size="sm" />
        <div>
          <p>
            <Link href={companyPath(company.domain)} className="company-card-name">
              About {company.name}
            </Link>
          </p>
          <p className="sw-small sw-muted">{company.domain}</p>
        </div>
      </div>
      <dl className="company-card-stats">
        <div>
          <dt>open roles</dt>
          <dd>{company.openJobs.toLocaleString("en-US")}</dd>
        </div>
        <div>
          <dt>list their pay</dt>
          <dd>{payShare}%</dd>
        </div>
        <div>
          <dt>remote roles</dt>
          <dd>{company.remoteJobs.toLocaleString("en-US")}</dd>
        </div>
        <div>
          <dt>new this week</dt>
          <dd>{company.newThisWeek.toLocaleString("en-US")}</dd>
        </div>
      </dl>
      <Link href={companyPath(company.domain)} className="sw-small">
        See all {company.openJobs === 1 ? "1 role" : `${String(company.openJobs)} roles`} at{" "}
        {company.name}
      </Link>
    </Card>
  );
}
