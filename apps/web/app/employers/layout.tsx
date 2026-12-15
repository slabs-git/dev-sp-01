import type { ReactNode } from "react";
import "./ats.css";

// Employer-only styles load here, not in the root layout, so job seeker pages
// don't download them (keeps the public pages' LCP budget).
export default function EmployersLayout({ children }: { children: ReactNode }) {
  return children;
}
