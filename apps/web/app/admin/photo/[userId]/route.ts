import { isAdmin } from "@samepath/admin";
import { photoForAdmin } from "@samepath/members";
import { db } from "@/lib/db";
import { currentUserId } from "@/lib/session";

export const dynamic = "force-dynamic";

/** Any member's photo, for the moderation queue. Admins only; everyone else gets a 404. */
export async function GET(_request: Request, { params }: { params: Promise<{ userId: string }> }) {
  const viewer = await currentUserId();
  if (!viewer || !(await isAdmin(db(), viewer))) return new Response("Not found", { status: 404 });
  const photo = await photoForAdmin(db(), (await params).userId);
  if (!photo) return new Response("Not found", { status: 404 });
  return new Response(new Uint8Array(photo.image), {
    headers: { "Content-Type": photo.contentType, "Cache-Control": "private, no-store" },
  });
}
