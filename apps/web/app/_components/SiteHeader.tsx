import Link from "next/link";
import { auth } from "@/auth";

const NAV = [
  { href: "/jobs", label: "Jobs" },
  { href: "/companies", label: "Companies" },
  { href: "/employers", label: "For employers" },
];

export async function SiteHeader() {
  const session = await auth();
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
                <Link href="/account" className="site-nav-link">
                  Account
                </Link>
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
