import { jobAccess, pipelineCsv, roleSummary } from "@samepath/employers";
import { slugify } from "@samepath/search";
import { db } from "@/lib/db";
import { currentUserId } from "@/lib/session";
import { siteUrl } from "@/lib/urls";

/** A role's pipeline as CSV. Owners and recruiters only; never cached. */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const companyId = new URL(req.url).searchParams.get("company") ?? "";
  const userId = await currentUserId();
  if (!userId || (await jobAccess(db(), userId, companyId, id)) !== "manage")
    return new Response("Not found", { status: 404 });
  const [csv, role] = await Promise.all([
    pipelineCsv(db(), companyId, id, userId, siteUrl()),
    roleSummary(db(), companyId, id),
  ]);
  if (!csv || !role) return new Response("Not found", { status: 404 });
  return new Response(`﻿${csv}`, {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="${slugify(role.title) || "role"}-pipeline.csv"`,
      "cache-control": "private, no-store",
    },
  });
}
