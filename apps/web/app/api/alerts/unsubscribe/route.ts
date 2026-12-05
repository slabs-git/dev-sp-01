import { unsubscribeSearch, verifyUnsubscribe } from "@samepath/members";
import { alertsSecret } from "@/lib/alerts";
import { db } from "@/lib/db";

export const dynamic = "force-dynamic";

/** RFC 8058 one-click unsubscribe: mail apps POST here from the List-Unsubscribe header. */
export async function POST(request: Request) {
  const url = new URL(request.url);
  const id = url.searchParams.get("id") ?? "";
  const sig = url.searchParams.get("sig") ?? "";
  if (!verifyUnsubscribe(id, sig, alertsSecret()))
    return new Response("Invalid link", { status: 400 });
  await unsubscribeSearch(db(), id);
  return new Response("Unsubscribed", { status: 200 });
}
