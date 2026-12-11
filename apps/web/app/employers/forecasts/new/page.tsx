import type { Metadata } from "next";
import Link from "next/link";
import { can, listTeams } from "@samepath/planning";
import { Card } from "@samepath/ui";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { requirePlanningRole } from "@/lib/planning";
import { ForecastForm } from "../ForecastForm";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "New forecast", robots: { index: false } };

type Props = { searchParams: Promise<Record<string, string | undefined>> };

export default async function NewForecastPage({ searchParams }: Props) {
  const sp = await searchParams;
  const { membership } = await requirePlanningRole(
    sp.company,
    "/employers/forecasts/new",
    can.forecast,
  );
  const companyId = membership.companyId;
  const teams = await listTeams(db(), companyId);
  if (!teams.length) redirect(`/employers/teams?company=${companyId}`);
  const err = (field: string) => (sp.error && sp.field === field ? sp.error : undefined);
  return (
    <div className="sw-container">
      <header className="page-head">
        <p className="sw-label">{membership.name}</p>
        <h1 className="sw-h1">New work forecast</h1>
        <p>
          Required FTE = volume × hours per unit ÷ (paid hours × (1 − shrinkage)).{" "}
          <Link href={`/employers/forecasts?company=${companyId}`}>Back to forecasts</Link>
        </p>
      </header>
      <Card className="post-card">
        <ForecastForm companyId={companyId} teams={teams} values={sp} err={err} />
      </Card>
    </div>
  );
}
