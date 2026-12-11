import type { Metadata } from "next";
import Link from "next/link";
import { can, listTeams } from "@samepath/planning";
import { Button, Card } from "@samepath/ui";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { requirePlanning } from "@/lib/planning";
import { NeedFields } from "../../_components/Plan";
import { createNeedAction } from "../../plan-actions";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "State a need", robots: { index: false } };

type Props = { searchParams: Promise<Record<string, string | undefined>> };

export default async function NewNeedPage({ searchParams }: Props) {
  const sp = await searchParams;
  const { access, membership } = await requirePlanning(sp.company, "/employers/needs/new");
  const companyId = membership.companyId;
  const teams = (await listTeams(db(), companyId)).filter((t) => can.createNeed(access, t.id));
  if (!teams.length) redirect(`/employers/needs?company=${companyId}`);
  const err = (field: string) => (sp.error && sp.field === field ? sp.error : undefined);
  const known = [
    "teamId",
    "title",
    "roleFamily",
    "skills",
    "fte",
    "neededBy",
    "location",
    "salaryMin",
    "salaryMax",
  ];
  const general = sp.error && !known.includes(sp.field ?? "") ? sp.error : undefined;
  const confirmsOwn = teams.every((t) => can.confirm(access, t.id));

  return (
    <div className="sw-container">
      <header className="page-head">
        <p className="sw-label">{membership.name}</p>
        <h1 className="sw-h1">State a need</h1>
        <p>
          {confirmsOwn
            ? "You manage these teams, so the need is confirmed as you save it and goes to finance to fund."
            : "The team’s manager confirms it next, then finance funds it."}
        </p>
      </header>
      <Card className="post-card">
        {general ? (
          <p className="sw-field-error" role="alert">
            {general}
          </p>
        ) : null}
        <form action={createNeedAction} className="block-form">
          <input type="hidden" name="companyId" value={companyId} />
          <NeedFields teams={teams} values={sp} err={err} />
          <div className="sw-row">
            <Button type="submit" variant="primary">
              Save need
            </Button>
            <Link href={`/employers/needs?company=${companyId}`}>Cancel</Link>
          </div>
        </form>
      </Card>
    </div>
  );
}
