import { listNotifications, markRead } from "@samepath/members";
import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { currentUserId } from "@/lib/session";

export const dynamic = "force-dynamic";

/** Open a notification: mark it read, then go where it points (always a path on this site). */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const userId = await currentUserId();
  const base = new URL(request.url);
  if (!userId) return NextResponse.redirect(new URL("/signin?next=%2Fnotifications", base));
  const { id } = await params;
  const mine = (await listNotifications(db(), userId, { limit: 200 })).find((n) => n.id === id);
  if (!mine) return NextResponse.redirect(new URL("/notifications", base));
  await markRead(db(), userId, [id]);
  const safe = mine.url.startsWith("/") && !mine.url.startsWith("//") ? mine.url : "/notifications";
  return NextResponse.redirect(new URL(safe, base));
}
