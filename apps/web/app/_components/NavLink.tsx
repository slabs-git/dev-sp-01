"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

/**
 * A navigation link that knows when it's the current section, so the header and the phone tab bar
 * can show where you are (the header lives in the root layout, which doesn't re-render on navigation).
 */
export function NavLink({
  href,
  match,
  className,
  children,
  ...rest
}: {
  href: string;
  /** Path prefixes that count as this section; defaults to the href. "/" matches only itself. */
  match?: string[];
  className?: string;
  children: ReactNode;
  "aria-label"?: string;
}) {
  const path = usePathname();
  const active = (match ?? [href]).some((m) =>
    m === "/" ? path === "/" : path === m || path.startsWith(`${m}/`),
  );
  return (
    <Link href={href} className={className} aria-current={active ? "page" : undefined} {...rest}>
      {children}
    </Link>
  );
}
