import type { Metadata } from "next";
import { Card } from "@samepath/ui";

export const metadata: Metadata = { title: "For employers" };

export default function EmployersPage() {
  return (
    <div className="sw-container">
      <div className="page-head">
        <h1 className="sw-h1">Hire from a board that job seekers trust</h1>
        <p>
          Your public roles are already on samepath if you use Greenhouse, Lever or Ashby. Claim
          your company page to confirm them, post new roles for free and see how many people view
          and apply.
        </p>
      </div>
      <Card>
        <h2 className="sw-h2">Free while we grow</h2>
        <p className="sw-muted">
          Direct posts are free during launch. Every post needs a salary range: it keeps you
          compliant with pay-transparency laws, and it’s why job seekers come here.
        </p>
      </Card>
    </div>
  );
}
