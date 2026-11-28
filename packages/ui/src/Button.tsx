import type { AnchorHTMLAttributes, ButtonHTMLAttributes, ReactNode } from "react";
import { cx } from "./cx";

export type ButtonVariant = "primary" | "secondary" | "quiet" | "accent" | "danger";
export type ButtonSize = "md" | "sm";

interface Common {
  /** primary = fern, at most once per view; accent = terracotta, rare; danger = destructive. */
  variant?: ButtonVariant | undefined;
  size?: ButtonSize | undefined;
  /** Optional 16px icon placed before the label. */
  icon?: ReactNode | undefined;
  block?: boolean | undefined;
}

const classes = ({ variant = "secondary", size = "md", block }: Common, extra?: string) =>
  cx("sw-btn", `sw-btn-${variant}`, `sw-btn-${size}`, block && "sw-btn-block", extra);

export function Button({
  variant,
  size,
  icon,
  block,
  className,
  children,
  type = "button",
  ...rest
}: Common & ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button type={type} className={classes({ variant, size, block }, className)} {...rest}>
      {icon ? (
        <span className="sw-btn-icon" aria-hidden="true">
          {icon}
        </span>
      ) : null}
      {children}
    </button>
  );
}

/** A link styled as a button, for navigation (Next's <Link> can be passed via `as`-free composition: wrap it). */
export function ButtonLink({
  variant,
  size,
  icon,
  block,
  className,
  children,
  ...rest
}: Common & AnchorHTMLAttributes<HTMLAnchorElement>) {
  return (
    <a className={classes({ variant, size, block }, className)} {...rest}>
      {icon ? (
        <span className="sw-btn-icon" aria-hidden="true">
          {icon}
        </span>
      ) : null}
      {children}
    </a>
  );
}

export { classes as buttonClasses };
