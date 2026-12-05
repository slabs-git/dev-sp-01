import { toQueryString, type SearchParams } from "@samepath/search";
import Link from "next/link";

export function Pagination({
  params,
  page,
  pageCount,
  basePath = "/jobs",
}: {
  params: SearchParams;
  page: number;
  pageCount: number;
  basePath?: string;
}) {
  if (pageCount <= 1) return null;
  const href = (p: number) => `${basePath}${toQueryString({ ...params, page: p })}`;
  return (
    <nav className="pagination" aria-label="Pagination">
      {page > 1 ? (
        <Link className="sw-btn sw-btn-secondary sw-btn-md" href={href(page - 1)} rel="prev">
          Previous
        </Link>
      ) : (
        <span />
      )}
      <span className="sw-small sw-muted">
        Page <span className="sw-numeric">{page}</span> of{" "}
        <span className="sw-numeric">{pageCount.toLocaleString("en-US")}</span>
      </span>
      {page < pageCount ? (
        <Link className="sw-btn sw-btn-secondary sw-btn-md" href={href(page + 1)} rel="next">
          Next
        </Link>
      ) : (
        <span />
      )}
    </nav>
  );
}
