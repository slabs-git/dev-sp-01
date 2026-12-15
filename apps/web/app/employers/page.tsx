import type { Metadata } from "next";
import { membershipsFor } from "@samepath/employers";
import Link from "next/link";
import { db } from "@/lib/db";
import { currentUserId } from "@/lib/session";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "For employers",
  description:
    "Post roles on samepath, review who applies with their profile, and move them through to hired on one board.",
  alternates: { canonical: "/employers" },
};

const STEPS = [
  {
    title: "Sign in with your work email",
    body: "Your company email is the verification. Nobody outside your domain can claim your page.",
  },
  {
    title: "Confirm your imported roles",
    body: "If you use Greenhouse, Lever or Ashby, your public roles are already here. Confirm them to show the verified badge.",
  },
  {
    title: "Post new roles free",
    body: "Direct posts need a salary range and go live after a quick review, usually within one business day.",
  },
];

const WHAT_YOU_GET = [
  {
    title: "Post a role in minutes",
    body: "A title, a pay range and what the job needs. Imported roles from Greenhouse, Lever or Ashby are already here.",
  },
  {
    title: "People apply with their profile",
    body: "No forms to fill in twice. Each application shows their skills against your role, and you see skills and outcomes, never photos.",
  },
  {
    title: "One board from new to hired",
    body: "Every applicant lands under New. Move them to Screening, Interviewing, Offer and Hired with one click, or pass with a private reason.",
  },
];

export default async function EmployersPage() {
  const userId = await currentUserId();
  const managing = userId ? await membershipsFor(db(), userId) : [];
  return (
    <div className="sw-container">
      <div className="page-head employers-head">
        <h1 className="sw-display">Hire from a board that job seekers trust</h1>
        <p>
          Post a role, review who applies, and move them through to hired, all on one board. If you
          use Greenhouse, Lever or Ashby, your public roles are already here.
        </p>
        <div className="sw-row">
          {managing.length ? (
            <Link href="/employers/dashboard" className="sw-btn sw-btn-primary sw-btn-md">
              Go to your roles
            </Link>
          ) : (
            <Link
              href={userId ? "/employers/claim" : "/signin?next=/employers/claim"}
              className="sw-btn sw-btn-primary sw-btn-md"
            >
              Claim your company
            </Link>
          )}
        </div>
      </div>
      <section aria-labelledby="start-h" className="spec-section">
        <h2 id="start-h" className="sw-h2">
          Getting started
        </h2>
        <ol className="spec-list spec-list-numbered">
          {STEPS.map((s) => (
            <li key={s.title}>
              <h3 className="spec-title">{s.title}</h3>
              <p>{s.body}</p>
            </li>
          ))}
        </ol>
      </section>
      <section aria-labelledby="get-h" className="spec-section">
        <h2 id="get-h" className="sw-h2">
          What you get
        </h2>
        <ul className="spec-list">
          {WHAT_YOU_GET.map((f) => (
            <li key={f.title}>
              <h3 className="spec-title">{f.title}</h3>
              <p>{f.body}</p>
            </li>
          ))}
        </ul>
      </section>
      <section aria-labelledby="free-h" className="spec-section spec-section-last">
        <h2 id="free-h" className="sw-h2">
          Free while we grow
        </h2>
        <p className="spec-statement">
          Direct posts are free during launch. Every post names the skills it needs, and we show job
          seekers how theirs match. Posts also need a salary range, which keeps you compliant with
          pay-transparency laws.
        </p>
      </section>
    </div>
  );
}
