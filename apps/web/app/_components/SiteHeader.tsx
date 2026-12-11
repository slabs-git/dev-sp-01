import { membershipsFor } from "@samepath/employers";
import { LeafMark } from "@samepath/ui";
import { unreadCount } from "@samepath/members";
import Link from "next/link";
import type { ReactNode } from "react";
import { auth } from "@/auth";
import { db } from "@/lib/db";
import { HeaderSearch } from "./HeaderSearch";
import { NavLink } from "./NavLink";

const icon = (d: ReactNode) => (
  <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" className="tab-icon">
    {d}
  </svg>
);
const ICONS = {
  home: icon(<path d="M4 11.5 12 4l8 7.5V20h-5.5v-5.5h-5V20H4z" />),
  jobs: icon(
    <>
      <circle cx="11" cy="11" r="6.5" />
      <path d="m16 16 4.5 4.5" />
    </>,
  ),
  saved: icon(<path d="M6.5 4h11v16.5L12 16.6l-5.5 3.9z" />),
  bell: icon(
    <path d="M12 3.5a6 6 0 0 0-6 6v3.2l-1.6 3a.9.9 0 0 0 .8 1.3h13.6a.9.9 0 0 0 .8-1.3L18 12.7V9.5a6 6 0 0 0-6-6ZM9.8 19a2.3 2.3 0 0 0 4.4 0" />,
  ),
  profile: icon(
    <>
      <circle cx="12" cy="8.5" r="4" />
      <path d="M4.5 20.5c.9-4 3.9-6 7.5-6s6.6 2 7.5 6" />
    </>,
  ),
  companies: icon(
    <path d="M4 20.5V6.5L12 3.5v17M12 9.5l8 2.5v8.5M2.5 20.5h19M7 9.5h2M7 13h2M7 16.5h2M15 14.5h2M15 17.5h2" />,
  ),
  employers: icon(
    <>
      <rect x="3.5" y="7.5" width="17" height="12" rx="2" />
      <path d="M9 7.5V5.5a1.5 1.5 0 0 1 1.5-1.5h3A1.5 1.5 0 0 1 15 5.5v2M3.5 13h17" />
    </>,
  ),
};

const NAV = [
  { href: "/jobs", label: "Jobs", match: ["/jobs", "/browse"] },
  { href: "/companies", label: "Companies" },
  { href: "/employers", label: "For employers" },
];

/**
 * Site navigation. Wide screens get the header links; phones get a compact top bar and a tab bar
 * fixed to the bottom, where thumbs reach. Only one of the two navigations is ever displayed.
 */
export async function SiteHeader() {
  const session = await auth();
  const userId = session?.user?.id;
  const unread = userId ? await unreadCount(db(), userId) : 0;
  // People who manage a company get their dashboard in the tab bar, in place of Saved.
  const hiring = userId ? (await membershipsFor(db(), userId)).length > 0 : false;
  const bellLabel = unread ? `Notifications, ${String(unread)} unread` : "Notifications";
  const count = unread ? (
    <span className="site-bell-count" aria-hidden="true">
      {unread > 9 ? "9+" : unread}
    </span>
  ) : null;

  const tabs = userId
    ? [
        { href: "/", label: "Home", icon: ICONS.home, match: ["/"] },
        {
          href: "/jobs",
          label: "Jobs",
          icon: ICONS.jobs,
          match: ["/jobs", "/browse", "/companies"],
        },
        hiring
          ? {
              href: "/employers/dashboard",
              label: "Hiring",
              icon: ICONS.employers,
              match: ["/employers"],
            }
          : { href: "/saved", label: "Saved", icon: ICONS.saved },
        {
          href: "/notifications",
          label: "Notifications",
          icon: ICONS.bell,
          unread,
        },
        {
          href: "/profile",
          label: "Profile",
          icon: ICONS.profile,
          match: ["/profile", "/account"],
        },
      ]
    : [
        { href: "/", label: "Home", icon: ICONS.home, match: ["/"] },
        { href: "/jobs", label: "Jobs", icon: ICONS.jobs, match: ["/jobs", "/browse"] },
        { href: "/companies", label: "Companies", icon: ICONS.companies },
        { href: "/employers", label: "For employers", icon: ICONS.employers },
      ];

  return (
    <>
      <header className="site-header">
        <div className="sw-container site-header-inner">
          <Link href="/" className="sw-wordmark" aria-label="samepath home">
            <LeafMark size={32} className="sw-wordmark-leaf" />
            samepath
          </Link>
          <HeaderSearch />
          <nav aria-label="Main" className="site-nav-wide">
            <ul className="site-nav">
              {NAV.map((item) => (
                <li key={item.href}>
                  <NavLink
                    href={item.href}
                    className="site-nav-link"
                    {...(item.match ? { match: item.match } : {})}
                  >
                    {item.label}
                  </NavLink>
                </li>
              ))}
              {userId ? (
                <li>
                  <span className="site-nav-member">
                    <NavLink
                      href="/notifications"
                      className="site-nav-link site-bell"
                      aria-label={bellLabel}
                    >
                      {ICONS.bell}
                      {count}
                    </NavLink>
                    <NavLink href="/saved" className="site-nav-link">
                      Saved
                    </NavLink>
                    <NavLink href="/profile" className="site-nav-link">
                      Profile
                    </NavLink>
                    <NavLink href="/account" className="site-nav-link">
                      Account
                    </NavLink>
                  </span>
                </li>
              ) : null}
            </ul>
          </nav>
          {userId ? null : (
            <Link href="/signin" className="sw-btn sw-btn-secondary sw-btn-sm site-signin">
              Sign in
            </Link>
          )}
        </div>
      </header>
      <nav aria-label="Main" className="tabbar">
        <ul>
          {tabs.map((t) => (
            <li key={t.href}>
              <NavLink
                href={t.href}
                className="tabbar-tab"
                {...(t.match ? { match: t.match } : {})}
                {...("unread" in t && t.unread ? { "aria-label": bellLabel } : {})}
              >
                {/* The count is drawn by CSS from data-count, so the tab's visible text is just
                    its label and the accessible name ("Notifications, 3 unread") contains it. */}
                <span
                  className="tab-glyph"
                  {...("unread" in t && t.unread
                    ? { "data-count": t.unread > 9 ? "9+" : String(t.unread) }
                    : {})}
                >
                  {t.icon}
                </span>
                <span className="tab-label">{t.label}</span>
              </NavLink>
            </li>
          ))}
        </ul>
      </nav>
    </>
  );
}
