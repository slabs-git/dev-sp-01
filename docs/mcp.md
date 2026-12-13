# Samepath MCP server

Samepath speaks the [Model Context Protocol](https://modelcontextprotocol.io), so people can search
jobs, read listings and check pay from Claude or any other MCP-capable assistant.

- **Endpoint:** `https://<site>/api/mcp` (Streamable HTTP, stateless, JSON responses)
- **Code:** `packages/mcp` (tools, keys, plans, metering), `apps/web/app/api/mcp/route.ts` (the route)
- **Keys:** people create and revoke them on `/account` ("Use Samepath in your AI assistant")

## Connecting

| Client                        | How                                                                                                     |
| ----------------------------- | ------------------------------------------------------------------------------------------------------- |
| Claude (web, desktop, mobile) | Settings → Connectors → Add custom connector → URL `https://<site>/api/mcp?key=sp_…` (or no key)        |
| Claude Code                   | `claude mcp add --transport http samepath https://<site>/api/mcp --header "Authorization: Bearer sp_…"` |
| Anything else                 | POST JSON-RPC to the endpoint with `Authorization: Bearer sp_…`                                         |

The key can go in the `Authorization` header or the `key` query parameter, for clients that only
take a URL. Header is preferred: query strings end up in proxy logs. A bad or revoked key gets a
401; it never falls back to anonymous.

## Tools

| Tool                        | Access   | What it does                                                              |
| --------------------------- | -------- | ------------------------------------------------------------------------- |
| `search_jobs`               | public   | Keyword or plain-language search with all the site's filters, 20 per page |
| `get_job`                   | public   | One job: description as text, pay, company facts, link                    |
| `similar_jobs`              | public   | Jobs like one job, at other companies                                     |
| `search_companies`          | public   | Company directory: open roles, roles with pay, remote, new this week      |
| `get_company`               | public   | One company by domain, with its newest jobs                               |
| `salary_insights`           | public   | Median and quartiles of annual USD pay for a kind of role, top hirers     |
| `account_usage`             | member   | The key's plan, quota and calls this month by tool                        |
| `list_saved_jobs`           | member   | The key owner's saved jobs                                                |
| `save_job`                  | member   | Save or unsave a job for the key owner                                    |
| `employer_listings`         | employer | Listings for the owner's companies, with 30-day views, applies and saves  |
| `employer_job_insights`     | employer | One listing's performance, pay vs market, fix-it checklist                |
| `employer_match_candidates` | employer | Open-to-work members who fit a listing, with matched and missing skills   |

Every result links back to the job or company page on Samepath, so assistant traffic turns into
site visits. Tools a caller's plan doesn't include are not listed at all.

Employer tools need **both** an employer-plan key **and** the key's owner being a member of the
company (`company_members`), so buying a plan never exposes another company's data. Candidate
matches go through the same `matchCandidates` rules as the web dashboard (live listings only,
open-to-work members only, pay-floor privacy).

## Plans and metering

Plans live in one file, `packages/mcp/src/plans.ts`:

| Plan        | Access                     | Quota                 | Intended price |
| ----------- | -------------------------- | --------------------- | -------------- |
| No key      | public                     | 60 calls / IP / hour  | free (a taste) |
| `free`      | public + member            | 1,000 calls / month   | free           |
| `developer` | public + member            | 100,000 calls / month | paid, TBD      |
| `employer`  | public + member + employer | 25,000 calls / month  | paid seat, TBD |

- Every allowed call is counted in `api_usage` by key, tool and month. That table is what
  usage-based billing reads (Stripe metered billing can report from it nightly).
- `api_keys.monthly_quota` overrides a plan's quota for custom deals.
- A paid plan is applied with `setKeyPlan(db, keyId, plan, quota?)`. Nothing calls it yet: the
  billing webhook (Stripe checkout → `setKeyPlan`) is the next step once prices are set.
- Anonymous hourly buckets are pruned daily by the worker's `prune-raw` job; key usage is kept.
- Keys are `sp_` plus 43 random characters; only a SHA-256 hash is stored, and the secret is shown
  once when created. Up to 10 live keys per person.

## Monetization options this supports

1. **Employer seats with MCP access** (`employer` plan): recruiters and hiring managers ask their
   assistant how listings are doing and who fits a role. Upsell on the existing employer side.
2. **Developer API** (`developer` plan): metered access to clean, de-duplicated listings with pay
   data, for job tools, career coaches and research. Price per 1,000 calls over the quota.
3. **Premium seeker tools**: add tools at the `member` level behind a paid flag (resume-to-job
   matching, pay negotiation context) without touching the transport.
4. **Promoted listings**: search results could carry clearly labeled sponsored jobs from the
   existing promotions system. Not built: label them as sponsored in the tool output if added.

## Not built yet

- OAuth for the MCP endpoint (Claude's connector UI can then sign people in instead of pasting a
  key). The key model maps onto OAuth tokens directly when that's added.
- Billing (Stripe products, checkout, webhook to `setKeyPlan`, usage reporting).
- An admin view of usage per key.
