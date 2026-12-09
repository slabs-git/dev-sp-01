import {
  companySizeLabel,
  companyStageLabel,
  formatMonth,
  formatUsdMillions,
} from "@samepath/core";
import type { CompanyDetail } from "@samepath/search";

/**
 * Size, stage and latest funding round. Shown for every company we have them for, verified or
 * not, with where the figures came from and when they were last checked.
 */
export function CompanyProfileFacts({ company }: { company: CompanyDetail }) {
  const size = companySizeLabel(company.sizeBand);
  const stage = companyStageLabel(company.stage);
  const round =
    company.lastRoundUsdM !== null && company.lastRoundOn
      ? { amount: formatUsdMillions(company.lastRoundUsdM), on: formatMonth(company.lastRoundOn) }
      : null;
  if (!size && !stage && !round) return null;
  return (
    <section className="company-profile" aria-label={`${company.name} at a glance`}>
      <dl className="company-facts">
        {size ? (
          <div>
            <dt>Size</dt>
            <dd>
              <span className="company-fact-value">{size}</span>
            </dd>
          </div>
        ) : null}
        {stage ? (
          <div>
            <dt>Stage</dt>
            <dd>
              <span className="company-fact-value">{stage}</span>
            </dd>
          </div>
        ) : null}
        {round ? (
          <div>
            <dt>Latest funding</dt>
            <dd>
              <span className="company-fact-value">{round.amount}</span>{" "}
              <span className="sw-small sw-muted">raised {round.on}</span>
            </dd>
          </div>
        ) : null}
      </dl>
      {company.profileCheckedOn ? (
        <p className="sw-small sw-muted company-profile-note">
          Checked {formatMonth(company.profileCheckedOn)}
          {company.profileSourceUrl ? (
            <>
              {" · "}
              <a href={company.profileSourceUrl} rel="nofollow noopener">
                Source
              </a>
            </>
          ) : null}
          . Size is an estimate.
        </p>
      ) : null}
    </section>
  );
}
