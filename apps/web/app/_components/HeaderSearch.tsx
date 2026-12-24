"use client";

import { usePathname } from "next/navigation";

/**
 * A job search box in the header on wide screens, so a search is one step from any page (as on
 * LinkedIn and Indeed). Home and the search page have their own, so it steps aside there.
 */
export function HeaderSearch() {
  const path = usePathname();
  if (path === "/" || path === "/jobs") return null;
  return (
    <form className="header-search" action="/jobs" method="get" role="search" aria-label="Site">
      <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
        <circle cx="11" cy="11" r="6.5" fill="none" stroke="currentColor" strokeWidth="2" />
        <path d="m16 16 4.5 4.5" stroke="currentColor" strokeWidth="2" />
      </svg>
      <label htmlFor="header-q" className="sw-visually-hidden">
        Search all jobs
      </label>
      <input
        id="header-q"
        name="q"
        type="search"
        placeholder="Jobs, skills or companies"
        autoComplete="off"
        data-slash-search="header"
        aria-keyshortcuts="/"
      />
      {/* A hint that "/" jumps here; the input itself carries the shortcut for screen readers. */}
      <kbd className="header-search-key" aria-hidden="true">
        /
      </kbd>
    </form>
  );
}
