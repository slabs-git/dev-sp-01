import { ImageResponse } from "next/og";
import {
  cardSummary,
  getPublicProfile,
  publicPhoto,
  RARITIES,
  RARITY_LABEL,
  SKILL_TYPE_LABEL,
  type CardFinish,
} from "@samepath/members";
import { db } from "@/lib/db";
import { OgLeaf } from "@/app/_components/OgLeaf";

export const alt = "A samepath profile card";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";
export const dynamic = "force-dynamic";

// sourceWFM Linen values (the share image is always the light theme).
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

export default async function CardImage({ params }: { params: Promise<{ handle: string }> }) {
  const p = await getPublicProfile(db(), decodeURIComponent((await params).handle));
  if (!p) {
    return new ImageResponse(
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          background: "#F6F1E7",
          fontSize: 56,
          color: "#2A2620",
        }}
      >
        <OgLeaf size={72} />
        samepath
      </div>,
      size,
    );
  }
  const s = cardSummary(p);
  const stored = p.photoVersion ? await publicPhoto(db(), p.handle) : null;
  const photo = stored
    ? `data:${stored.contentType};base64,${stored.image.toString("base64")}`
    : null;
  const f = FINISH[p.cardFinish];
  const gilt = s.rarity === "grove" || s.rarity === "evergreen";
  const level = RARITIES.indexOf(s.rarity);
  const stat = (label: string, value: string | number) => (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "center", flex: 1 }}>
      <div style={{ fontSize: 34, color: "#2A2620", fontWeight: 600 }}>{String(value)}</div>
      <div style={{ fontSize: 13, color: "#6B6255", textTransform: "uppercase", letterSpacing: 1 }}>
        {label}
      </div>
    </div>
  );

  return new ImageResponse(
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        background: "#F6F1E7",
        padding: 56,
        gap: 64,
        alignItems: "center",
      }}
    >
      {/* The card */}
      <div
        style={{
          width: 380,
          height: 518,
          display: "flex",
          padding: gilt ? 8 : 4,
          borderRadius: 28,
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
            borderRadius: 22,
            background: "#FFFBF4",
            overflow: "hidden",
          }}
        >
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              padding: "18px 22px",
              background: f.soft,
            }}
          >
            <div
              style={{
                fontSize: 30,
                color: "#2A2620",
                fontWeight: 600,
                maxWidth: 230,
                overflow: "hidden",
              }}
            >
              {p.displayName}
            </div>
            <div style={{ display: "flex", gap: 5 }}>
              {RARITIES.map((r, i) => (
                <div
                  key={r}
                  style={{
                    width: 12,
                    height: 12,
                    borderRadius: 3,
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
              height: 190,
              background: f.main,
              position: "relative",
              alignItems: "flex-end",
              justifyContent: "center",
            }}
          >
            <div
              style={{
                position: "absolute",
                left: 30,
                bottom: 0,
                width: 120,
                height: 160,
                borderRadius: "999px 999px 0 0",
                background: f.soft,
                opacity: 0.55,
              }}
            />
            <div
              style={{
                position: "absolute",
                right: 34,
                bottom: 0,
                width: 140,
                height: 130,
                borderRadius: "999px 999px 0 0",
                background: "#C9962E",
                opacity: 0.8,
              }}
            />
            {/* The arch portrait frame, as on the card: the headshot, or initials without one. */}
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                width: 136,
                height: 170,
                overflow: "hidden",
                borderRadius: "999px 999px 0 0",
                border: `6px solid ${gilt ? "#C9962E" : "#FFFBF4"}`,
                borderBottom: "none",
                background: "#FFFBF4",
              }}
            >
              {photo ? (
                // eslint-disable-next-line jsx-a11y/alt-text
                <img src={photo} width={136} height={170} style={{ objectFit: "cover" }} />
              ) : (
                <div style={{ display: "flex", fontSize: 64, color: "#2A2620", fontWeight: 600 }}>
                  {p.displayName
                    .split(/\s+/)
                    .slice(0, 2)
                    .map((w) => w[0]?.toUpperCase() ?? "")
                    .join("")}
                </div>
              )}
            </div>
          </div>
          <div style={{ display: "flex", padding: "14px 22px 0", fontSize: 20, color: "#6B6255" }}>
            {s.mix.length
              ? `${s.mix
                  .slice(0, 2)
                  .map((m) => SKILL_TYPE_LABEL[m.type])
                  .join(" · ")} type`
              : "Unclassified"}
            {s.signature ? ` · ${s.signature.name}` : ""}
          </div>
          <div style={{ display: "flex", padding: "18px 10px 0" }}>
            {stat("Blocks", s.blocks)}
            {stat("Skills", s.skills.length)}
            {stat("Outcomes", s.outcomes)}
            {stat("Verified", s.verified)}
          </div>
          <div
            style={{
              display: "flex",
              margin: "22px 22px 0",
              height: 12,
              borderRadius: 6,
              overflow: "hidden",
              background: "#EDE5D6",
            }}
          >
            {s.mix.map((m) => (
              <div
                key={m.type}
                style={{
                  width: `${(m.share * 100).toFixed(1)}%`,
                  height: 12,
                  background: TYPE_COLOR[m.type] ?? "#D8CCB7",
                }}
              />
            ))}
          </div>
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              padding: "18px 22px",
              marginTop: "auto",
              fontSize: 18,
              color: "#6B6255",
            }}
          >
            <span>@{p.handle}</span>
            <span>STR {s.strength}</span>
          </div>
        </div>
      </div>

      {/* The words */}
      <div style={{ display: "flex", flexDirection: "column", flex: 1, gap: 24 }}>
        <div
          style={{
            display: "flex",
            fontSize: 26,
            color: f.main === "#C9962E" ? "#7A5810" : f.main,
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
            fontSize: 64,
            lineHeight: 1.05,
            color: "#2A2620",
            fontWeight: 600,
            letterSpacing: -1.5,
          }}
        >
          {p.displayName}
        </div>
        {p.headline ? (
          <div style={{ display: "flex", fontSize: 32, lineHeight: 1.3, color: "#2A2620" }}>
            {p.headline.slice(0, 120)}
          </div>
        ) : null}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 2,
            fontSize: 28,
            color: "#6B6255",
            marginTop: 16,
          }}
        >
          <OgLeaf size={36} />
          samepath
        </div>
      </div>
    </div>,
    size,
  );
}
