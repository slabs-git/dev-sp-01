import { ImageResponse } from "next/og";
import {
  cardSummary,
  featuredBadges,
  flairInfo,
  publicPhoto,
  RARITIES,
  RARITY_LABEL,
  SKILL_TYPE_LABEL,
  type CardFinish,
  type PublicProfile,
} from "@samepath/members";
import { db } from "@/lib/db";
import { OgLeaf } from "./OgLeaf";

/**
 * Share images of a public card, one per shape social sites use:
 * - wide 1200×630: link previews and posts on LinkedIn, X, Facebook, Bluesky, Threads
 * - square 1080×1080: Instagram and LinkedIn feed posts
 * - story 1080×1920: Instagram, TikTok, Snapchat and WhatsApp stories
 * Everything on them comes from the public card, so nothing private (email, salary floor) can leak.
 * The default next/og font has no symbol glyphs, so badges and flair are words here, not marks.
 */
export const SHARE_FORMATS = {
  wide: { width: 1200, height: 630 },
  square: { width: 1080, height: 1080 },
  story: { width: 1080, height: 1920 },
} as const;
export type ShareFormat = keyof typeof SHARE_FORMATS;
export const isShareFormat = (v: string): v is ShareFormat => v in SHARE_FORMATS;

// sourceWFM Linen values (share images are always the light theme).
const FINISH: Record<CardFinish, { main: string; soft: string }> = {
  fern: { main: "#3F6B4A", soft: "#DCE6D3" },
  terracotta: { main: "#A44A2F", soft: "#F4E1D5" },
  ochre: { main: "#C9962E", soft: "#F3E6C4" },
  sage: { main: "#7C8C6B", soft: "#E3E6D8" },
  bark: { main: "#3B2F25", soft: "#EDE5D6" },
};
const TYPE_COLOR: Record<string, string> = {
  code: "#3F6B4A",
  data: "#C9962E",
  cloud: "#7C8C6B",
  design: "#A44A2F",
  product: "#9B2F3A",
  people: "#8F8370",
  ops: "#3B2F25",
  craft: "#D8CCB7",
};
const INK = "#2A2620";
const MUTED = "#6B6255";
const PAPER = "#F6F1E7";

const initials = (name: string) =>
  name
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? "")
    .join("");

/** The card itself at scale k (k = 1 is 380×518). */
function CardFace({ p, photo, k }: { p: PublicProfile; photo: string | null; k: number }) {
  const s = cardSummary(p);
  const f = FINISH[p.cardFinish];
  const gilt = s.rarity === "grove" || s.rarity === "evergreen";
  const level = RARITIES.indexOf(s.rarity);
  const n = (v: number) => Math.round(v * k);
  const stat = (label: string, value: number) => (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "center", flex: 1 }}>
      <div style={{ fontSize: n(34), color: INK, fontWeight: 600 }}>{String(value)}</div>
      <div style={{ fontSize: n(13), color: MUTED, textTransform: "uppercase", letterSpacing: 1 }}>
        {label}
      </div>
    </div>
  );
  return (
    <div
      style={{
        width: n(380),
        height: n(518),
        display: "flex",
        flex: "none",
        padding: n(gilt ? 8 : 4),
        borderRadius: n(28),
        background: gilt
          ? "linear-gradient(135deg, #C9962E, #F3E6C4 45%, #C9962E 60%, #7A5810)"
          : f.main,
        boxShadow: "0 16px 40px rgba(59,47,37,0.18)",
      }}
    >
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          flex: 1,
          borderRadius: n(22),
          background: "#FFFBF4",
          overflow: "hidden",
        }}
      >
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            padding: `${String(n(18))}px ${String(n(22))}px`,
            background: f.soft,
          }}
        >
          <div
            style={{
              display: "flex",
              fontSize: n(30),
              color: INK,
              fontWeight: 600,
              maxWidth: n(230),
              overflow: "hidden",
            }}
          >
            {p.displayName}
          </div>
          <div style={{ display: "flex", gap: n(5) }}>
            {RARITIES.map((r, i) => (
              <div
                key={r}
                style={{
                  width: n(12),
                  height: n(12),
                  borderRadius: n(3),
                  transform: "rotate(45deg)",
                  background: i <= level ? f.main : "#D8CCB7",
                }}
              />
            ))}
          </div>
        </div>
        <div
          style={{
            display: "flex",
            height: n(190),
            background: f.main,
            position: "relative",
            alignItems: "flex-end",
            justifyContent: "center",
          }}
        >
          <div
            style={{
              position: "absolute",
              left: n(30),
              bottom: 0,
              width: n(120),
              height: n(160),
              borderRadius: "999px 999px 0 0",
              background: f.soft,
              opacity: 0.55,
            }}
          />
          <div
            style={{
              position: "absolute",
              right: n(34),
              bottom: 0,
              width: n(140),
              height: n(130),
              borderRadius: "999px 999px 0 0",
              background: "#C9962E",
              opacity: 0.8,
            }}
          />
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              width: n(136),
              height: n(170),
              overflow: "hidden",
              borderRadius: "999px 999px 0 0",
              border: `${String(n(6))}px solid ${gilt ? "#C9962E" : "#FFFBF4"}`,
              borderBottom: "none",
              background: "#FFFBF4",
            }}
          >
            {photo ? (
              // next/og draws plain <img>; next/image doesn't apply here.
              // eslint-disable-next-line jsx-a11y/alt-text, @next/next/no-img-element
              <img src={photo} width={n(136)} height={n(170)} style={{ objectFit: "cover" }} />
            ) : (
              <div style={{ display: "flex", fontSize: n(64), color: INK, fontWeight: 600 }}>
                {initials(p.displayName)}
              </div>
            )}
          </div>
        </div>
        <div
          style={{
            display: "flex",
            padding: `${String(n(14))}px ${String(n(22))}px 0`,
            fontSize: n(20),
            color: MUTED,
          }}
        >
          {s.mix.length
            ? `${s.mix
                .slice(0, 2)
                .map((m) => SKILL_TYPE_LABEL[m.type])
                .join(" · ")} type`
            : "Unclassified"}
          {s.signature ? ` · ${s.signature.name}` : ""}
        </div>
        <div style={{ display: "flex", padding: `${String(n(18))}px ${String(n(10))}px 0` }}>
          {stat("Milestones", s.blocks)}
          {stat("Skills", s.skills.length)}
          {stat("Outcomes", s.outcomes)}
          {stat("Verified", s.verified)}
        </div>
        <div
          style={{
            display: "flex",
            margin: `${String(n(22))}px ${String(n(22))}px 0`,
            height: n(12),
            borderRadius: n(6),
            overflow: "hidden",
            background: "#EDE5D6",
          }}
        >
          {s.mix.map((m) => (
            <div
              key={m.type}
              style={{
                width: `${(m.share * 100).toFixed(1)}%`,
                height: n(12),
                background: TYPE_COLOR[m.type] ?? "#D8CCB7",
              }}
            />
          ))}
        </div>
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            padding: `${String(n(18))}px ${String(n(22))}px`,
            marginTop: "auto",
            fontSize: n(18),
            color: MUTED,
          }}
        >
          <span>@{p.handle}</span>
          <span>STR {s.strength}</span>
        </div>
      </div>
    </div>
  );
}

/** Pills for flair, badges and certifications (words only; see the note at the top). */
function Pills({
  items,
  size,
  color,
  background,
}: {
  items: string[];
  size: number;
  color: string;
  background: string;
}) {
  if (!items.length) return null;
  return (
    <div style={{ display: "flex", flexWrap: "wrap", gap: Math.round(size * 0.45) }}>
      {items.map((t) => (
        <div
          key={t}
          style={{
            display: "flex",
            alignItems: "center",
            gap: Math.round(size * 0.35),
            padding: `${String(Math.round(size * 0.3))}px ${String(Math.round(size * 0.7))}px`,
            borderRadius: 999,
            fontSize: size,
            color,
            background,
          }}
        >
          <div
            style={{
              width: Math.round(size * 0.4),
              height: Math.round(size * 0.4),
              borderRadius: 999,
              background: color,
            }}
          />
          {t}
        </div>
      ))}
    </div>
  );
}

const clip = (s: string, max: number) => (s.length > max ? `${s.slice(0, max - 1).trimEnd()}…` : s);

/** The words beside or under the card: tier, name, headline, flair, badges, certifications. */
function Words({
  p,
  scale,
  align,
  url,
}: {
  p: PublicProfile;
  scale: number;
  align: "start" | "center";
  url: string;
}) {
  const s = cardSummary(p);
  const f = FINISH[p.cardFinish];
  const accent = f.main === "#C9962E" ? "#7A5810" : f.main;
  const n = (v: number) => Math.round(v * scale);
  const flair = p.flair.map((id) => flairInfo(id)?.label ?? "").filter(Boolean);
  const badges = featuredBadges(s.achievements, 4).map((b) => b.name);
  const certs = s.certifications.slice(0, 3).map((c) => clip(c.title, 42));
  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        flex: 1,
        gap: n(20),
        alignItems: align === "center" ? "center" : "flex-start",
        textAlign: align === "center" ? "center" : "left",
      }}
    >
      <div
        style={{
          display: "flex",
          fontSize: n(24),
          color: accent,
          fontWeight: 600,
          letterSpacing: 3,
          textTransform: "uppercase",
        }}
      >
        {RARITY_LABEL[s.rarity]} card
      </div>
      <div
        style={{
          display: "flex",
          fontSize: n(60),
          lineHeight: 1.05,
          color: INK,
          fontWeight: 600,
          letterSpacing: -1.5,
        }}
      >
        {p.displayName}
      </div>
      {p.headline ? (
        <div style={{ display: "flex", fontSize: n(28), lineHeight: 1.3, color: INK }}>
          {clip(p.headline, 120)}
        </div>
      ) : null}
      <Pills items={flair} size={n(22)} color={accent} background={f.soft} />
      <Pills items={badges} size={n(20)} color="#7A5810" background="#F3E6C4" />
      {certs.length ? (
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            gap: n(6),
            alignItems: align === "center" ? "center" : "flex-start",
          }}
        >
          <div
            style={{
              display: "flex",
              fontSize: n(16),
              color: MUTED,
              letterSpacing: 2,
              textTransform: "uppercase",
            }}
          >
            Certifications
          </div>
          {certs.map((c) => (
            <div key={c} style={{ display: "flex", fontSize: n(22), color: INK }}>
              {c}
            </div>
          ))}
        </div>
      ) : null}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: n(8),
          fontSize: n(24),
          color: MUTED,
          marginTop: n(8),
        }}
      >
        <OgLeaf size={n(32)} />
        {url.replace(/^https?:\/\//, "")}
      </div>
    </div>
  );
}

async function photoFor(p: PublicProfile) {
  const stored = p.photoVersion ? await publicPhoto(db(), p.handle) : null;
  return stored ? `data:${stored.contentType};base64,${stored.image.toString("base64")}` : null;
}

export function notFoundImage(format: ShareFormat) {
  return new ImageResponse(
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        background: PAPER,
        fontSize: 56,
        color: INK,
      }}
    >
      <OgLeaf size={72} />
      samepath
    </div>,
    SHARE_FORMATS[format],
  );
}

export async function renderShareImage(
  p: PublicProfile,
  format: ShareFormat,
  url: string,
  headers?: Record<string, string>,
) {
  const photo = await photoFor(p);
  const size = SHARE_FORMATS[format];
  const body =
    format === "story" ? (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          // Centred, clear of the top and bottom bands where stories put their own buttons.
          justifyContent: "center",
          background: PAPER,
          padding: "200px 80px",
          gap: 64,
        }}
      >
        <CardFace p={p} photo={photo} k={1.6} />
        <Words p={p} scale={1.15} align="center" url={url} />
      </div>
    ) : (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          background: PAPER,
          padding: format === "square" ? "72px 64px" : 56,
          gap: format === "square" ? 48 : 64,
          alignItems: "center",
        }}
      >
        <CardFace p={p} photo={photo} k={format === "square" ? 1.15 : 1} />
        <Words p={p} scale={format === "square" ? 0.95 : 0.9} align="start" url={url} />
      </div>
    );
  return new ImageResponse(body, headers ? { ...size, headers } : size);
}
