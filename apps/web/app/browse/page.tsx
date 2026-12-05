import type { Metadata } from "next";
import { ROLE_FAMILIES } from "@samepath/search";
import Link from "next/link";
import { indexableLandingPages } from "@/lib/landing";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Browse tech jobs by role and city",
  description:
    "Tech jobs by role, remote and city, straight from employers’ own hiring systems, with pay up front.",
  alternates: { canonical: "/browse" },
};

export default async function BrowsePage() {
  const pages = await indexableLandingPages();
  return (
    <div className="sw-container">
      <header className="page-head">
        <h1 className="sw-h1">Browse tech jobs</h1>
        <p>
          Every role family, remote-only and in the biggest tech cities. Counts update several times
          a day.
        </p>
      </header>
      <div className="browse-grid">
        {ROLE_FAMILIES.map((family) => {
          const mine = pages.filter((p) => p.family.key === family.key);
          if (!mine.length) return null;
          return (
            <section
              key={family.key}
              className="browse-family"
              aria-labelledby={`fam-${family.key}`}
            >
              <h2 id={`fam-${family.key}`} className="sw-h3">
                {family.name}
              </h2>
              <ul>
                {mine.map((p) => (
                  <li key={p.slug}>
                    <Link href={`/browse/${p.slug}`}>
                      {p.remote ? "Remote" : (p.city ?? "All locations")}
                    </Link>{" "}
                    <span className="sw-small sw-muted sw-numeric">
                      {p.count.toLocaleString("en-US")}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
      </div>
    </div>
  );
}
