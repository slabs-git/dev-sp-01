import { Button } from "@samepath/ui";
import { hideCompanyAction, showCompanyAction } from "./actions";

/**
 * "Hide from my job searches" on a company page, or, once hidden, a note with a way back. The
 * company's own page keeps listing its jobs either way.
 */
export function HideCompany({
  companyId,
  name,
  hidden,
  back,
}: {
  companyId: string;
  name: string;
  hidden: boolean;
  back: string;
}) {
  return (
    <form action={hidden ? showCompanyAction : hideCompanyAction} className="hide-company">
      <input type="hidden" name="companyId" value={companyId} />
      <input type="hidden" name="back" value={back} />
      {hidden ? (
        <span className="sw-small sw-muted">Hidden from your searches, feed and alerts.</span>
      ) : null}
      <Button
        type="submit"
        variant="quiet"
        size="sm"
        aria-label={`${hidden ? "Show in my searches" : "Hide from my job searches"}: ${name}`}
      >
        {hidden ? "Show in my searches" : "Hide from my job searches"}
      </Button>
    </form>
  );
}
