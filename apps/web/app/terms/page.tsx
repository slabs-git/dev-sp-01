import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "Terms of service",
  description: "The terms for job seekers and employers using samepath.",
  alternates: { canonical: "/terms" },
};

const UPDATED = "28 November 2026";

export default function TermsPage() {
  return (
    <div className="sw-container">
      <article className="legal">
        <header className="page-head">
          <h1 className="sw-h1">Terms of service</h1>
          <p className="sw-small sw-muted">Last updated {UPDATED}</p>
        </header>
        <p className="draft-banner" role="note">
          <strong>Draft for legal review.</strong> This is a plain-language draft written before
          launch. It has not yet been reviewed by a lawyer, and placeholders in [BRACKETS] still
          need real details.
        </p>

        <p>
          These terms are an agreement between you and [COMPANY LEGAL NAME] (“samepath”, “we”). By
          using samepath you agree to them. There’s a section for everyone, one for job seekers and
          one for employers.
        </p>

        <h2>For everyone</h2>
        <ul>
          <li>
            You need to be at least 16 to use samepath, and old enough to work where you live.
          </li>
          <li>
            Keep your sign-in email secure. Anyone with access to your inbox can sign in as you.
          </li>
          <li>
            Don’t misuse the service: no scraping beyond what our{" "}
            <Link href="/robots.txt">robots.txt</Link> allows, no attempts to get around rate limits
            or security, and no content that is unlawful, harassing or misleading.
          </li>
          <li>
            We may suspend accounts that break these terms. If we do, we’ll tell you why unless the
            law or safety prevents it.
          </li>
          <li>
            Our <Link href="/privacy">privacy policy</Link> explains how we handle your information.
          </li>
        </ul>

        <h2>For job seekers</h2>
        <ul>
          <li>samepath is free for job seekers. We will never charge you to search or apply.</li>
          <li>
            Most listings come from employers’ own hiring systems. We check them often and show
            where each came from, but we don’t guarantee that a job is still open, that its details
            are complete, or that you’ll be hired.
          </li>
          <li>
            You apply on the employer’s own site, under their terms and privacy policy. samepath
            doesn’t see or store your application.
          </li>
          <li>
            Match scores are a guide based on your profile milestones. They rank listings; they
            never hide them.
          </li>
          <li>
            If a listing looks wrong or fake, please use “Report this job”. Never pay an employer to
            apply.
          </li>
        </ul>

        <h2>For employers</h2>
        <ul>
          <li>
            You may only claim and manage a company you’re authorized to act for. We verify this
            through your work email domain and may ask for more.
          </li>
          <li>
            Every job you post must be a real, open position at your company, with an accurate
            salary range for the role and location, and an application link on your own site or
            hiring system.
          </li>
          <li>
            Jobs must follow employment law, including equal opportunity and pay-transparency rules
            where they apply. Don’t ask applicants for money, sensitive personal information up
            front, or anything unrelated to hiring.
          </li>
          <li>
            We review direct posts before they go live and may reject or remove any listing that
            breaks these terms or that job seekers report and we confirm is a problem.
          </li>
          <li>
            Imported listings come from your public job board. You can confirm or remove them at any
            time from your dashboard, and removal is permanent until you ask us to restore it.
          </li>
          <li>
            Direct posts are free during launch. If we introduce paid features, we’ll announce
            prices before charging anything.
          </li>
        </ul>

        <h2>Content and takedowns</h2>
        <p>
          Employers own their listings and grant us a license to display, index and share them to
          run samepath. If you believe content on samepath infringes your rights, email [CONTACT
          EMAIL] with the page and the reason, and we’ll respond within two business days.
        </p>

        <h2>Disclaimers and liability</h2>
        <p>
          samepath is provided “as is”. To the extent the law allows, we aren’t liable for indirect
          or consequential losses, or for hiring decisions made by employers or candidates.
          [LIABILITY CAP AND GOVERNING LAW TO BE SET WITH COUNSEL.]
        </p>

        <h2>Changes and contact</h2>
        <p>
          If we change these terms in a way that matters, we’ll update the date above and tell
          account holders by email before the change takes effect. Questions: [CONTACT EMAIL].
        </p>
      </article>
    </div>
  );
}
