import type { CompanyFacts } from "@samepath/employers";

const replyText = (h: number) =>
  h < 24
    ? "within a day"
    : h < 72
      ? `in about ${String(Math.round(h / 24))} days`
      : "in more than 3 days";

/**
 * The measured facts about a company. Each one shows only when there's enough data to be fair;
 * `showEmpty` (the employer's own view) explains what's missing instead.
 */
export function CompanyFactsList({
  facts,
  showEmpty = false,
}: {
  facts: CompanyFacts;
  showEmpty?: boolean;
}) {
  const items: { label: string; value: string; note: string }[] = [];
  // Pay coverage is for the employer's own view; the public page leads with skills.
  if (showEmpty && facts.payListed !== null)
    items.push({
      label: "Pay listed",
      value: `${String(Math.round(facts.payListed * 100))}%`,
      note: `of ${String(facts.openRoles)} open roles show a pay range`,
    });
  else if (showEmpty)
    items.push({ label: "Pay listed", value: "–", note: "Shown once you have 3 open roles" });
  if (facts.replyHours !== null)
    items.push({
      label: "Replies to candidates",
      value: replyText(facts.replyHours),
      note: "typical time to answer a message",
    });
  else if (showEmpty)
    items.push({
      label: "Replies to candidates",
      value: "–",
      note: "Shown after 3 replies to candidates",
    });
  if (facts.hiresThroughSamepath)
    items.push({
      label: "Hired through samepath",
      value: String(facts.hiresThroughSamepath),
      note: "in the last year",
    });
  else if (showEmpty)
    items.push({
      label: "Hired through samepath",
      value: "–",
      note: "Record a hire on a role to show it",
    });
  if (!items.length) return null;
  return (
    <dl className="company-facts">
      {items.map((i) => (
        <div key={i.label}>
          <dt>{i.label}</dt>
          <dd>
            <span className="company-fact-value">{i.value}</span>{" "}
            <span className="sw-small sw-muted">{i.note}</span>
          </dd>
        </div>
      ))}
    </dl>
  );
}
