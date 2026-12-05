import { publicPhoto } from "@samepath/members";
import { db } from "@/lib/db";

export const dynamic = "force-dynamic";

/**
 * A public card's headshot. Cached for an hour at most even when versioned, so a takedown, a
 * deleted account or a card made private stops showing it soon after.
 */
export async function GET(request: Request, { params }: { params: Promise<{ handle: string }> }) {
  const photo = await publicPhoto(db(), decodeURIComponent((await params).handle));
  if (!photo) return new Response("Not found", { status: 404 });
  const versioned = new URL(request.url).searchParams.get("v") === photo.version;
  return new Response(new Uint8Array(photo.image), {
    headers: {
      "Content-Type": photo.contentType,
      "Cache-Control": versioned ? "public, max-age=3600" : "public, max-age=300",
      ETag: `"${photo.version}"`,
      "Content-Disposition": "inline",
    },
  });
}
