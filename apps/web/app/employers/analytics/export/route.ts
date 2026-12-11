import { analyticsCsv, can, monthStart, needByMonth, planningAccess } from "@samepath/planning";
import { db } from "@/lib/db";
import { currentUserId } from "@/lib/session";

/** Need, funding and fills by cost center and month, for FP&A's model. Never cached. */
export async function GET(req: Request) {
  const params = new URL(req.url).searchParams;
  const companyId = params.get("company") ?? "";
  const userId = await currentUserId();
  const access = userId ? await planningAccess(db(), userId, companyId) : null;
  if (!access || !can.analytics(access)) return new Response("Not found", { status: 404 });
  const raw = params.get("from") ?? "";
  const from = /^\d{4}-\d{2}$/.test(raw) ? `${raw}-01` : monthStart(new Date());
  const csv = analyticsCsv(await needByMonth(db(), access, from, 12));
  return new Response(`﻿${csv}`, {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="hiring-need-${from.slice(0, 7)}.csv"`,
      "cache-control": "private, no-store",
    },
  });
}
