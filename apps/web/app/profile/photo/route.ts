import { ownPhoto } from "@samepath/members";
import { db } from "@/lib/db";
import { currentUserId } from "@/lib/session";

export const dynamic = "force-dynamic";

/** The signed-in owner's own photo, for the preview while their card is private. */
export async function GET() {
  const userId = await currentUserId();
  const photo = userId ? await ownPhoto(db(), userId) : null;
  if (!photo) return new Response("Not found", { status: 404 });
  return new Response(new Uint8Array(photo.image), {
    headers: { "Content-Type": photo.contentType, "Cache-Control": "private, no-store" },
  });
}
