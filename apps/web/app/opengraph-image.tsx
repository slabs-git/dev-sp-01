import { ImageResponse } from "next/og";
import { OgLeaf } from "./_components/OgLeaf";

export const alt = "samepath: tech jobs that are real, recent and show their pay";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

/** The default share card, in sourceWFM Linen: wordmark, promise and the arch motif. */
export default function OpengraphImage() {
  return new ImageResponse(
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        background: "#F6F1E7",
        padding: 72,
        position: "relative",
      }}
    >
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          width: 640,
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 4,
            fontSize: 44,
            color: "#2A2620",
            fontWeight: 700,
            letterSpacing: -1.5,
          }}
        >
          <OgLeaf size={58} />
          samepath
        </div>
        <div
          style={{
            display: "flex",
            fontSize: 68,
            lineHeight: 1.08,
            color: "#2A2620",
            fontWeight: 600,
            letterSpacing: -2,
          }}
        >
          Tech jobs that are real, recent and show their pay.
        </div>
        <div style={{ display: "flex", fontSize: 28, color: "#6B6255" }}>
          Free for job seekers, always.
        </div>
      </div>
      <div
        style={{
          position: "absolute",
          right: 72,
          bottom: 0,
          width: 380,
          height: 460,
          display: "flex",
        }}
      >
        <div
          style={{
            position: "absolute",
            left: 0,
            bottom: 0,
            width: 170,
            height: 460,
            background: "#3F6B4A",
            borderRadius: "999px 999px 0 0",
          }}
        />
        <div
          style={{
            position: "absolute",
            left: 190,
            bottom: 0,
            width: 190,
            height: 340,
            background: "#F4E1D5",
            borderRadius: "999px 999px 0 0",
          }}
        />
        <div
          style={{
            position: "absolute",
            left: 220,
            bottom: 0,
            width: 130,
            height: 240,
            background: "#C9962E",
            borderRadius: "999px 999px 0 0",
          }}
        />
        <div
          style={{
            position: "absolute",
            left: 255,
            bottom: 0,
            width: 60,
            height: 130,
            background: "#F6F1E7",
            borderRadius: "999px 999px 0 0",
          }}
        />
      </div>
    </div>,
    size,
  );
}
