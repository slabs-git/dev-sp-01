import { applicationsCsv, listApplications } from "@samepath/members";
import { db } from "@/lib/db";
import { currentUserId } from "@/lib/session";
import { jobPath, siteUrl } from "@/lib/urls";

export const dynamic = "force-dynamic";

/** The signed-in person's own application tracker as a spreadsheet. Never cached. */
export async function GET() {
  const userId = await currentUserId();
  if (!userId) return new Response("Sign in to download your applications.", { status: 401 });
  const rows = await listApplications(db(), userId);
  const origin = siteUrl();
  const csv = applicationsCsv(rows, (r) => `${origin}${jobPath(r)}`);
  // The byte-order mark makes Excel read the file as UTF-8.
  return new Response(`\uFEFF${csv}`, {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="samepath-applications-${new Date().toISOString().slice(0, 10)}.csv"`,
      "cache-control": "private, no-store",
    },
  });
}
