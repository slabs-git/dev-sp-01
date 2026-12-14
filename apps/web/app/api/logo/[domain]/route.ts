import { companies } from "@samepath/db";
import { eq } from "drizzle-orm";
import { isIP } from "node:net";
import { db } from "@/lib/db";

export const dynamic = "force-dynamic";

/**
 * A company's icon, fetched on the server and cached, so job rows can show real logos without
 * sending visitors' browsers to every employer's site. Only for companies on samepath, only raster
 * images (never SVG, which could carry script on our origin), at most 256 KB. 404 when there is
 * none: the monogram underneath then stays.
 */

const MAX_BYTES = 256 * 1024;
const TIMEOUT_MS = 2500;
const DAY = 86_400;
const TYPES = [
  "image/png",
  "image/x-icon",
  "image/vnd.microsoft.icon",
  "image/jpeg",
  "image/webp",
  "image/gif",
];

type Hit = { body: Uint8Array; type: string } | null;
const memo = new Map<string, { hit: Hit; until: number }>();

/** A public host name: letters, digits, dots and dashes, with a dot, and never an IP address. */
const publicHost = (host: string) =>
  /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(host) && !isIP(host) && !host.endsWith(".internal");

async function fetchImage(url: string, hops = 2): Promise<Hit> {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  if (u.protocol !== "https:" || !publicHost(u.hostname)) return null;
  const res = await fetch(u, {
    redirect: "manual",
    signal: AbortSignal.timeout(TIMEOUT_MS),
    headers: { accept: "image/png,image/x-icon,image/*;q=0.8" },
  }).catch(() => null);
  if (!res) return null;
  if (res.status >= 300 && res.status < 400) {
    const next = res.headers.get("location");
    return next && hops > 0 ? fetchImage(new URL(next, u).toString(), hops - 1) : null;
  }
  const type = (res.headers.get("content-type") ?? "").split(";")[0]!.trim().toLowerCase();
  if (!res.ok || !TYPES.includes(type)) return null;
  const length = Number(res.headers.get("content-length") ?? 0);
  if (length > MAX_BYTES) return null;
  const body = new Uint8Array(await res.arrayBuffer().catch(() => new ArrayBuffer(0)));
  if (!body.byteLength || body.byteLength > MAX_BYTES) return null;
  return { body, type };
}

async function findLogo(domain: string, logoUrl: string | null): Promise<Hit> {
  const candidates = [
    ...(logoUrl ? [logoUrl] : []),
    `https://${domain}/apple-touch-icon.png`,
    `https://www.${domain}/apple-touch-icon.png`,
    `https://${domain}/favicon.ico`,
  ];
  for (const url of candidates) {
    const hit = await fetchImage(url);
    if (hit) return hit;
  }
  return null;
}

export async function GET(_request: Request, { params }: { params: Promise<{ domain: string }> }) {
  const domain = decodeURIComponent((await params).domain).toLowerCase();
  const none = () =>
    new Response(null, { status: 404, headers: { "Cache-Control": `public, max-age=${DAY}` } });
  if (!publicHost(domain)) return none();

  let entry = memo.get(domain);
  if (!entry || entry.until < Date.now()) {
    const [company] = await db()
      .select({ logoUrl: companies.logoUrl })
      .from(companies)
      .where(eq(companies.domain, domain))
      .limit(1);
    if (!company) return none();
    const hit = await findLogo(domain, company.logoUrl);
    entry = { hit, until: Date.now() + (hit ? 7 : 1) * DAY * 1000 };
    if (memo.size > 5000) memo.clear();
    memo.set(domain, entry);
  }
  if (!entry.hit) return none();
  return new Response(Buffer.from(entry.hit.body), {
    headers: {
      "Content-Type": entry.hit.type,
      "Cache-Control": `public, max-age=${7 * DAY}, stale-while-revalidate=${DAY}`,
      "Content-Security-Policy": "default-src 'none'",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
