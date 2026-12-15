# Billing: what Samepath sells and how payments work

All prices live in `packages/billing/src/catalog.ts`. Change them there; the pricing page,
checkout, upgrade prompts and the admin revenue view follow.

| What                | Who pays     | Price                                  | Unlocks                                                                                                                 |
| ------------------- | ------------ | -------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| Free                | everyone     | $0                                     | Search, alerts, tracker, profile, share card, skill growth, 5 tailored resumes a month, 1,000 API calls a month per key |
| Plus                | a job seeker | $9/mo                                  | Unlimited tailored resumes                                                                                              |
| Developer API       | a person     | $49/mo                                 | Every API / MCP key lifted to 100,000 calls a month                                                                     |
| Hire                | a company    | $99/mo, 14-day trial                   | Candidate matches, invites, shortlists, saved talent searches, outreach; employer API seat for the team                 |
| Workforce           | a company    | $399/mo, 14-day trial                  | Everything in Hire, plus staffing needs, forecasts, budget, analytics and the analytics CSV                             |
| Home page promotion | a company    | $79 / $149 / $249 for 7 / 14 / 30 days | One labelled slot in the home page carousel; refunded in full if not approved                                           |

Posting, importing and confirming roles stay free for employers: listings are what job seekers
come for. Nobody can pay to rank higher in search.

## Modes

| Environment                      | Mode     | What happens                                                                      |
| -------------------------------- | -------- | --------------------------------------------------------------------------------- |
| `STRIPE_SECRET_KEY` set          | `stripe` | Real checkout on Stripe's hosted page, webhooks grant plans                       |
| `BILLING_FAKE=1` (no Stripe key) | `fake`   | Checkout completes on our own site via `/api/billing/fake` (tests and demos only) |
| neither                          | `off`    | Nothing for sale and every feature open, exactly as before billing existed        |

## Turning payments on

1. Create a Stripe account and copy the secret key (start with the test-mode `sk_test_…` key).
2. In Stripe, Developers → Webhooks → Add endpoint: `https://samepath.io/api/billing/webhook`,
   events `checkout.session.completed`, `customer.subscription.created`,
   `customer.subscription.updated`, `customer.subscription.deleted`. Copy the signing secret.
3. In Stripe, Settings → Billing → Customer portal: turn on cancel and update payment method.
4. In Render, set `STRIPE_SECRET_KEY` and `STRIPE_WEBHOOK_SECRET`, then redeploy.

No products or prices need creating in Stripe: checkout sends the price inline.

## How it fits together

- `packages/billing`: the catalog, Stripe REST calls (no SDK), webhook signature checks, the
  fake, and the tables (`billing_customers`, `subscriptions`, `payments`; migration
  `0021_billing`).
- Plans are only granted by provider events (`handleEvent`), never by a page.
- Pages ask for a feature (`companyHas`, `userHas`, `requireCompanyFeature` in
  `apps/web/lib/billing.ts`), never for a plan by name.
- Promotions are created `unpaid` while billing is on and move to `pending` (the review queue)
  when payment lands. Rejecting one in the admin console refunds it.
- When a plan changes, the owner's (or the whole team's) API keys move to the matching MCP plan.
- Admin → Revenue shows MRR, run rate, trials and promotion revenue this month.
