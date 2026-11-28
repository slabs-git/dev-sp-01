import type { Metadata } from "next";
import { Card } from "@samepath/ui";
import { membershipsFor } from "@samepath/employers";
import Link from "next/link";
import { db } from "@/lib/db";
import { currentUserId } from "@/lib/session";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "For employers",
  description:
    "Claim your company on samepath to confirm imported roles, post new ones free and see views and apply clicks.",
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

export default async function EmployersPage() {
  const userId = await currentUserId();
  const managing = userId ? await membershipsFor(db(), userId) : [];
  return (
    <div className="sw-container">
      <div className="page-head employers-head">
        <h1 className="sw-h1">Hire from a board that job seekers trust</h1>
        <p>
          Your public roles are already on samepath if you use Greenhouse, Lever or Ashby. Claim
          your company page to confirm them, post new roles for free and see how many people view
          and apply.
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
      <ol className="home-steps employers-steps">
        {STEPS.map((s) => (
          <li key={s.title}>
            <h2 className="sw-h3">{s.title}</h2>
            <p>{s.body}</p>
          </li>
        ))}
      </ol>
      <Card className="employers-card">
        <h2 className="sw-h2">Free while we grow</h2>
        <p className="sw-muted">
          Direct posts are free during launch. Every post needs a salary range: it keeps you
          compliant with pay-transparency laws, and it’s why job seekers come here.
        </p>
      </Card>
    </div>
  );
}
