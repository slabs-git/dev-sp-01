import { hideCompanyAction } from "../companies/actions";

/**
 * "Hide company" on a job card in search results: leaves every job from that company out of the
 * person's searches, feed and alerts. A real form, so it works without JavaScript.
 */
export function HideCompanyButton({
  domain,
  name,
  back,
}: {
  domain: string;
  name: string;
  back: string;
}) {
  return (
    <form action={hideCompanyAction} className="hide-company-form">
      <input type="hidden" name="companyDomain" value={domain} />
      <input type="hidden" name="back" value={back} />
      <button
        type="submit"
        className="sw-btn sw-btn-quiet sw-btn-sm"
        aria-label={`Hide company: ${name}`}
      >
        Hide company
      </button>
    </form>
  );
}
