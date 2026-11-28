import Link from "next/link";
import { unreadCount } from "@samepath/members";
import { auth } from "@/auth";
import { db } from "@/lib/db";

const NAV = [
  { href: "/jobs", label: "Jobs" },
  { href: "/companies", label: "Companies" },
  { href: "/employers", label: "For employers" },
];

export async function SiteHeader() {
  const session = await auth();
  const userId = session?.user?.id;
  const unread = userId ? await unreadCount(db(), userId) : 0;
  return (
    <header className="site-header">
      <div className="sw-container site-header-inner">
        <Link href="/" className="sw-wordmark" aria-label="samepath home">
          samepath
          <span className="sw-wordmark-dot" aria-hidden="true">
            .
          </span>
        </Link>
        <nav aria-label="Main">
          <ul className="site-nav">
            {NAV.map((item) => (
              <li key={item.href}>
                <Link href={item.href} className="site-nav-link">
                  {item.label}
                </Link>
              </li>
            ))}
            <li>
              {session?.user ? (
                <span className="site-nav-member">
                  <Link
                    href="/notifications"
                    className="site-nav-link site-bell"
                    aria-label={
                      unread ? `Notifications, ${String(unread)} unread` : "Notifications"
                    }
                  >
                    <svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true">
                      <path d="M10 2.5a5 5 0 0 0-5 5v2.8L3.6 13a.8.8 0 0 0 .7 1.2h11.4a.8.8 0 0 0 .7-1.2L15 10.3V7.5a5 5 0 0 0-5-5ZM8 15.5a2 2 0 0 0 4 0" />
                    </svg>
                    {unread ? (
                      <span className="site-bell-count" aria-hidden="true">
                        {unread > 9 ? "9+" : unread}
                      </span>
                    ) : null}
                  </Link>
                  <Link href="/saved" className="site-nav-link">
                    Saved
                  </Link>
                  <Link href="/profile" className="site-nav-link">
                    Profile
                  </Link>
                  <Link href="/account" className="site-nav-link">
                    Account
                  </Link>
                </span>
              ) : (
                <Link href="/signin" className="sw-btn sw-btn-secondary sw-btn-sm site-signin">
                  Sign in
                </Link>
              )}
            </li>
          </ul>
        </nav>
      </div>
    </header>
  );
}
