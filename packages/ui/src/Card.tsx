import type { HTMLAttributes } from "react";
import { cx } from "./cx";

/** Raised surface with a line hairline, radius-lg and shadow-soft. `flat` drops the shadow (cards in lists). */
export function Card({
  flat,
  className,
  ...rest
}: HTMLAttributes<HTMLDivElement> & { flat?: boolean }) {
  return <div className={cx("sw-card", flat && "sw-card-flat", className)} {...rest} />;
}
