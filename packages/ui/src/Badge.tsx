import type { ReactNode } from "react";
import { cx } from "./cx";

export type BadgeTone = "neutral" | "fern" | "ochre" | "berry" | "terracotta";

/** A one-to-three-word status pill. The tone carries meaning; the dot and words mean colour is never alone. */
export function Badge({
  tone = "neutral",
  dot = true,
  className,
  children,
}: {
  tone?: BadgeTone;
  dot?: boolean;
  className?: string;
  children: ReactNode;
}) {
  return (
    <span className={cx("sw-badge", `sw-badge-${tone}`, className)}>
      {dot ? <span className="sw-badge-dot" aria-hidden="true" /> : null}
      {children}
    </span>
  );
}
