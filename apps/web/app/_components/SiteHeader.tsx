import Link from "next/link";

const NAV = [
  { href: "/jobs", label: "Jobs" },
  { href: "/companies", label: "Companies" },
  { href: "/employers", label: "For employers" },
];

export function SiteHeader() {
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
          </ul>
        </nav>
      </div>
    </header>
  );
}
