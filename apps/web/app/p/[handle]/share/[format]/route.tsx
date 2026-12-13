import { getPublicProfile } from "@samepath/members";
import { db } from "@/lib/db";
import { siteUrl } from "@/lib/urls";
import { isShareFormat, renderShareImage } from "@/app/_components/ShareImage";

export const dynamic = "force-dynamic";

/**
 * A public card as an image to post: /p/<handle>/share/<wide|square|story>. Add ?download=1 to get
 * it as a file. Only public cards render; anything else is a plain 404.
 */
export async function GET(
  req: Request,
  { params }: { params: Promise<{ handle: string; format: string }> },
) {
  const { handle, format } = await params;
  if (!isShareFormat(format)) return new Response("Not found", { status: 404 });
  const p = await getPublicProfile(db(), decodeURIComponent(handle));
  if (!p) return new Response("Not found", { status: 404 });
  const download = new URL(req.url).searchParams.get("download") === "1";
  return renderShareImage(p, format, `${siteUrl()}/p/${p.handle}`, {
    // Short cache: the card changes as the owner edits their profile.
    "Cache-Control": "public, max-age=300, s-maxage=300",
    "X-Robots-Tag": "noindex",
    ...(download
      ? { "Content-Disposition": `attachment; filename="samepath-${p.handle}-${format}.png"` }
      : {}),
  });
}
