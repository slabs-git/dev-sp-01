import { CompanyLogo } from "./CompanyLogo";

const TONES = ["fern", "terracotta", "ochre", "sage"] as const;

/** A stable colour per company, so the same employer looks the same everywhere. */
export function toneOf(domain: string) {
  let h = 0;
  for (const ch of domain) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return TONES[h % TONES.length];
}

export const monogram = (name: string) =>
  name
    .split(/\s+/)
    .filter((w) => /^[A-Za-z0-9]/.test(w))
    .slice(0, 2)
    .map((w) => w.charAt(0).toUpperCase())
    .join("");

/**
 * The company's icon on a quiet tile, with its monogram underneath until the icon loads (or when
 * it has none). Decorative: the company's name is always written next to it.
 */
export function CompanyMark({
  name,
  domain,
  size = "md",
  className,
}: {
  name: string;
  domain: string;
  size?: "sm" | "md" | "lg";
  className?: string;
}) {
  return (
    <span
      className={["company-mark", `company-mark-${size}`, className].filter(Boolean).join(" ")}
      data-tone={toneOf(domain)}
      aria-hidden="true"
    >
      {monogram(name)}
      <CompanyLogo domain={domain} />
    </span>
  );
}
