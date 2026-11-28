import { publicPhoto } from "@samepath/members";
import { db } from "@/lib/db";

export const dynamic = "force-dynamic";

/** A public card's headshot. Versioned URLs (?v=) are immutable; anything else is cached briefly. */
export async function GET(request: Request, { params }: { params: Promise<{ handle: string }> }) {
  const photo = await publicPhoto(db(), decodeURIComponent((await params).handle));
  if (!photo) return new Response("Not found", { status: 404 });
  const versioned = new URL(request.url).searchParams.get("v") === photo.version;
  return new Response(new Uint8Array(photo.image), {
    headers: {
      "Content-Type": photo.contentType,
      "Cache-Control": versioned ? "public, max-age=31536000, immutable" : "public, max-age=300",
      ETag: `"${photo.version}"`,
      "Content-Disposition": "inline",
    },
  });
}
