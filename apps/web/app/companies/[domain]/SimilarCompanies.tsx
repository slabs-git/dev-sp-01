import { similarCompanies } from "@samepath/search";
import { skillLabel } from "@samepath/members";
import Link from "next/link";
import { db } from "@/lib/db";
import { companyPath } from "@/lib/urls";
import { CompanyMark } from "../../_components/CompanyMark";

/**
 * "Similar companies hiring": other companies whose open roles ask for the same skills this one
 * asks for most. Streams in after the roles (it waits on their skills), so it never holds up the
 * page.
 */
export async function SimilarCompanies({
  companyId,
  name,
  skills,
  hiddenBy,
}: {
  companyId: string;
  name: string;
  skills: string[];
  hiddenBy?: string | undefined;
}) {
  const similar = await similarCompanies(db(), {
    companyId,
    skills: skills.slice(0, 5),
    ...(hiddenBy ? { hiddenBy } : {}),
  });
  if (!similar.length) return null;
  return (
    <section className="similar-companies" aria-labelledby="similar-companies-heading">
      <h2 id="similar-companies-heading" className="sw-h2">
        Similar companies hiring
      </h2>
      <p className="sw-small sw-muted similar-companies-lede">
        Companies asking for the same skills as {name}.
      </p>
      <ul className="similar-companies-list">
        {similar.map((c) => (
          <li key={c.domain} className="similar-company">
            <CompanyMark name={c.name} domain={c.domain} />
            <div className="similar-company-text">
              <Link href={companyPath(c.domain)} className="similar-company-name" prefetch={false}>
                {c.name}
              </Link>
              <span className="sw-small sw-muted">
                <span className="sw-numeric">{c.matching.toLocaleString("en-US")}</span> matching{" "}
                {c.matching === 1 ? "role" : "roles"} · asks for{" "}
                {c.shared.map(skillLabel).join(", ")}
              </span>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
