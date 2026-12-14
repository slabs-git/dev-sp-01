import Link from "next/link";

export function SiteFooter() {
  return (
    <footer className="site-footer">
      <div className="sw-container site-footer-inner">
        <p className="sw-small sw-muted">
          samepath is free for job seekers. Every listing links back to the employer&rsquo;s own
          posting.
        </p>
        <ul className="site-footer-links sw-small">
          <li>
            <Link href="/jobs">Search jobs</Link>
          </li>
          <li>
            <Link href="/browse">Browse by role and city</Link>
          </li>
          <li>
            <Link href="/companies">Companies</Link>
          </li>
          <li>
            <Link href="/privacy">Privacy</Link>
          </li>
          <li>
            <Link href="/terms">Terms</Link>
          </li>
          <li>
            <Link href="/employers">For employers</Link>
          </li>
          <li>
            <Link href="/pricing">Pricing</Link>
          </li>
        </ul>
      </div>
    </footer>
  );
}
