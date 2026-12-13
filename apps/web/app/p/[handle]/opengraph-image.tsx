import { getPublicProfile } from "@samepath/members";
import { db } from "@/lib/db";
import { siteUrl } from "@/lib/urls";
import { notFoundImage, renderShareImage, SHARE_FORMATS } from "@/app/_components/ShareImage";

export const alt = "A samepath profile card";
export const size = SHARE_FORMATS.wide;
export const contentType = "image/png";
export const dynamic = "force-dynamic";

export default async function CardImage({ params }: { params: Promise<{ handle: string }> }) {
  const p = await getPublicProfile(db(), decodeURIComponent((await params).handle));
  if (!p) return notFoundImage("wide");
  return renderShareImage(p, "wide", `${siteUrl()}/p/${p.handle}`);
}
