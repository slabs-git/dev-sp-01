import type { Metadata } from "next";
import { Card } from "@samepath/ui";
import Link from "next/link";

export const metadata: Metadata = { title: "Check your email", robots: { index: false } };

export default function CheckEmailPage() {
  return (
    <div className="sw-container auth-page">
      <Card className="auth-card" role="status">
        <div className="auth-arch" aria-hidden="true" />
        <h1 className="sw-h1">Check your inbox</h1>
        <p>
          We sent you a sign-in link. It works once, for the next 24 hours, on this device or
          another.
        </p>
        <p className="sw-small sw-muted">
          Nothing there? Check spam, or <Link href="/signin">ask for a new link</Link>.
        </p>
      </Card>
    </div>
  );
}
