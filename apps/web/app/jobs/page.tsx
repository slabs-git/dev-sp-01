import type { Metadata } from "next";
import { EmptyState } from "@samepath/ui";
import Link from "next/link";

export const metadata: Metadata = { title: "Jobs" };

// Replaced by the real search in milestone M3.
export default function JobsPage() {
  return (
    <div className="sw-container">
      <div className="page-head">
        <h1 className="sw-h1">Jobs</h1>
      </div>
      <EmptyState
        title="The first listings are on their way"
        action={<Link href="/">Back to home</Link>}
      >
        We’re importing tech roles from employers’ own hiring systems. Search opens here shortly.
      </EmptyState>
    </div>
  );
}
