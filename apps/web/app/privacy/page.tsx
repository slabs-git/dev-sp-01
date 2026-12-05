import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "Privacy policy",
  description:
    "What samepath collects, why, who processes it, and how to download or delete your data.",
  alternates: { canonical: "/privacy" },
};

const UPDATED = "5 December 2026";

/** Processors we use or plan to use; each only receives what its job needs. */
const PROCESSORS = [
  {
    name: "Neon (or another managed Postgres host)",
    what: "Stores the database: your account, profile, saved items and activity.",
    where: "United States",
  },
  {
    name: "Render",
    what: "Hosts the website.",
    where: "United States",
  },
  {
    name: "GitHub (Actions)",
    what: "Runs our scheduled background jobs, such as importing listings and sending the alert emails you ask for.",
    where: "United States",
  },
  {
    name: "Resend",
    what: "Sends sign-in links and the alert emails you ask for. Receives your email address and the email’s content.",
    where: "United States",
  },
  {
    name: "Google",
    what: "Only if you choose “Continue with Google”: confirms your identity and shares your name and email.",
    where: "United States",
  },
  {
    name: "PostHog",
    what: "Product analytics, if enabled. Receives event names (for example “job saved”) with a one-way scrambled id, never your name or email.",
    where: "United States or EU",
  },
  {
    name: "Sentry",
    what: "Error reports, if enabled. Receives technical details of server errors (page, error message), not your profile.",
    where: "United States",
  },
];

export default function PrivacyPage() {
  return (
    <div className="sw-container">
      <article className="legal">
        <header className="page-head">
          <h1 className="sw-h1">Privacy policy</h1>
          <p className="sw-small sw-muted">Last updated {UPDATED}</p>
        </header>
        <p className="draft-banner" role="note">
          <strong>Draft for legal review.</strong> This is a plain-language draft written before
          launch. It has not yet been reviewed by a lawyer, and placeholders in [BRACKETS] still
          need real details.
        </p>

        <p>
          samepath is a job board for tech roles. This policy explains what we collect, why, who
          helps us process it, and how you stay in control. The short version: we collect what we
          need to run the board, we never sell your data, and you can download or delete it at any
          time.
        </p>

        <h2>Who we are</h2>
        <p>
          samepath is run by [COMPANY LEGAL NAME], [REGISTERED ADDRESS]. For anything in this
          policy, email [CONTACT EMAIL].
        </p>

        <h2>What we collect</h2>
        <h3>If you just browse</h3>
        <ul>
          <li>
            Which job pages are viewed and which apply links are clicked, without your name, so
            employers see how their listings perform.
          </li>
          <li>
            Standard server logs (IP address, browser type, the page requested), kept for up to 30
            days for security and to stop abuse.
          </li>
        </ul>
        <h3>If you create an account</h3>
        <ul>
          <li>Your email address, and your name if you sign in with Google.</li>
          <li>What you choose to save: jobs, searches and how often you want alert emails.</li>
          <li>
            Your profile, if you fill it in: headline, target roles, salary floor, locations, work
            preference and experience blocks.
          </li>
        </ul>
        <h3>If you manage a company</h3>
        <ul>
          <li>
            Your work email (which verifies you can manage the company), the jobs you post and the
            actions you take on listings.
          </li>
        </ul>
        <h3>If you report a listing</h3>
        <ul>
          <li>The reason, any details you add, and your account if you were signed in.</li>
        </ul>

        <h2>How we use it</h2>
        <ul>
          <li>
            To run the board: sign you in, save what you ask us to, and send the alerts you choose.
          </li>
          <li>
            To show employers anonymous counts of views, saves and apply clicks on their listings.
          </li>
          <li>
            To keep the board trustworthy: review direct posts, act on reports, and stop spam and
            abuse.
          </li>
          <li>
            To improve samepath, using counts and trends rather than individual browsing histories.
          </li>
        </ul>
        <p>
          We do not sell or rent your personal information, and we do not share it for cross-context
          behavioral advertising. Your salary floor is never shown to employers. Recruiters can only
          see your profile if you turn on recruiter visibility, and you can turn it off at any time.
        </p>

        <h2>Who processes it</h2>
        <p>
          These service providers process data on our behalf, under contracts that limit them to
          doing so:
        </p>
        <table className="legal-table">
          <thead>
            <tr>
              <th scope="col">Provider</th>
              <th scope="col">What for</th>
              <th scope="col">Where</th>
            </tr>
          </thead>
          <tbody>
            {PROCESSORS.map((p) => (
              <tr key={p.name}>
                <th scope="row">{p.name}</th>
                <td>{p.what}</td>
                <td>{p.where}</td>
              </tr>
            ))}
          </tbody>
        </table>

        <h2 id="cookies">Cookies</h2>
        <p>
          We use one cookie: a sign-in cookie that keeps you signed in for up to 30 days. It’s
          strictly necessary, so we don’t ask for consent, and we don’t use advertising or tracking
          cookies. Analytics, when enabled, is measured on our servers without cookies. The cookie
          notice remembers that you’ve seen it in your browser’s local storage, not a cookie.
        </p>

        <h2>How long we keep it</h2>
        <ul>
          <li>
            Your account and everything tied to it: until you delete your account, then removed
            immediately.
          </li>
          <li>
            View and apply-click counts: kept for employer statistics, with no link to you once your
            account is deleted.
          </li>
          <li>Sign-in links: expire after 24 hours. Server logs: up to 30 days.</li>
        </ul>

        <h2>Your choices and rights</h2>
        <p>
          You can <Link href="/account">download your data or delete your account</Link> yourself,
          at any time. You can change or turn off alert emails from{" "}
          <Link href="/saved?tab=searches">Saved</Link> or the link in any alert.
        </p>
        <p>
          Depending on where you live, including California (CCPA/CPRA) and the EU and UK (GDPR),
          you may also have the right to know what we hold, correct it, object to or restrict how we
          use it, and complain to a data protection authority. Email [CONTACT EMAIL] and we’ll
          respond within 30 days. We won’t treat you differently for using these rights.
        </p>

        <h2>Security</h2>
        <p>
          Data is encrypted in transit, sign-in uses one-time email links rather than passwords, and
          access to production data is limited to the people who need it to run samepath.
        </p>

        <h2>Children</h2>
        <p>samepath is for people looking for work and is not directed to children under 16.</p>

        <h2>Changes</h2>
        <p>
          If we change this policy in a way that matters, we’ll update the date above and tell
          account holders by email first.
        </p>
      </article>
    </div>
  );
}
