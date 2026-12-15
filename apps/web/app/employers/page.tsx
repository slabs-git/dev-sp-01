import type { Metadata } from "next";
import { membershipsFor } from "@samepath/employers";
import Link from "next/link";
import { db } from "@/lib/db";
import { currentUserId } from "@/lib/session";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "For employers",
  description:
    "Claim your company on samepath: see how each role performs, meet open-to-work candidates who match it, and promote roles on the home page.",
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

const PLAN = [
  {
    title: "Forecasts for any work",
    body: "Claims, tickets, site visits or roadmap points turn into required FTE by team, with shrinkage and headcount taken into account.",
  },
  {
    title: "One vetted need",
    body: "Each need records who confirmed it, which budget line funds it, and every change after recruiting starts.",
  },
  {
    title: "Analytics finance can use",
    body: "Need vs. funded vs. filled by cost center and month, unfunded cost, hiring lag cost and time to fill, exported in the shape FP&A models take.",
  },
];

const WHAT_YOU_GET = [
  {
    title: "A control panel for every role",
    body: "Views over time, apply rate against the samepath average, saves, and your pay against similar open roles. A “Needs you” list says what to do next.",
  },
  {
    title: "Candidates who asked to be found",
    body: "People who are open to work, ranked by the skills your listing names and by how complete and verified their profile is. Invite them in one click; we send the email.",
  },
  {
    title: "The top of the home page",
    body: "Promote a role in the slot job seekers see first, right under the home page search. You get how often it was seen, clicks and click rate, and can pause it any time.",
  },
  {
    title: "A fair first look",
    body: "You see skills, outcomes and verification, never photos or pay expectations. Good people stop being filtered out for the wrong reasons.",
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
          Your public roles are already on samepath if you use Greenhouse, Lever or Ashby. Claim
          your company to see how each role performs, meet open-to-work candidates who match it, and
          put your best roles at the top of the home page.
        </p>
        <div className="sw-row">
          {managing.length ? (
            <Link href="/employers/dashboard" className="sw-btn sw-btn-primary sw-btn-md">
              Go to your dashboard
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
      <section aria-labelledby="plan-h" className="spec-section">
        <div>
          <h2 id="plan-h" className="sw-h2">
            Plan your hiring before the req
          </h2>
          <p className="sw-muted spec-intro">
            Work out what staffing every team needs, not just the contact center. Workforce planners
            forecast the work, managers confirm the need, finance funds it, and recruiters get a
            vetted role that publishes here in one click.
          </p>
        </div>
        <ul className="spec-list">
          {PLAN.map((f) => (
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
