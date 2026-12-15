# samepath

Jobs that fit your skills. Samepath reads every listing for the skills it asks for, shows how yours match, and helps you recognize and show off what you can do. A job board fed by employers' own hiring systems
(Greenhouse, Lever, Ashby) and direct employer posts, with block-based profiles that show how you match
each role skill by skill. Free for job seekers.

Built on the sourceWFM design system. The plan lives in the "Job Board Build Plan" doc; the milestone log
is in [`docs/build-queue.md`](docs/build-queue.md).

## What's here

| Area          | What it does                                                                                                                                                                                                                                             |
| ------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Search        | Full-text + typo-tolerant search over open listings, filters for location, remote, seniority, salary floor, listed pay and posting date; one row per role across sources                                                                                 |
| Job pages     | Salary first, source and last-checked date, JobPosting structured data, apply via the employer's own site, report a listing                                                                                                                              |
| SEO           | 180 role, remote and city landing pages (thin ones noindexed), sitemap, robots, share cards                                                                                                                                                              |
| Accounts      | Magic-link and Google sign-in, data export, immediate deletion                                                                                                                                                                                           |
| Job seekers   | Saved jobs, saved searches with daily or weekly alert emails, block profiles, opt-in public profile cards that reward completion and verification (work email or vouches), not tenure                                                                    |
| Employers     | Claim a company with a work email, per-role stats and matches, a hiring pipeline with team notes and votes, conversations with interested candidates, hiring-manager seats, daily new-match alerts                                                       |
| Planning      | Teams and cost centers; staffing needs confirmed by managers, funded by FP&A and vetted by recruiters before they publish as roles; budget CSV import; WFM forecasts for any work that propose needs; need vs funded vs filled analytics with CSV export |
| Admin         | Review queue, reports, feed health, duplicates, removals                                                                                                                                                                                                 |
| Trust and ops | Rate limits, privacy and terms drafts, server-side analytics and error reporting (off until configured)                                                                                                                                                  |

## Layout

| Path                                | What it is                                                                                                       |
| ----------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `apps/web`                          | Next.js site (server-rendered pages, server actions, CSP headers)                                                |
| `apps/worker`                       | pg-boss worker: ingestion, alerts, pruning; CLI for seed, demo data, admin grants                                |
| `packages/ui`                       | sourceWFM tokens and components (Linen and Night garden themes)                                                  |
| `packages/core`                     | Job model, title normalization, fingerprints, salary / remote / seniority parsing                                |
| `packages/db`                       | Drizzle schema, SQL migrations, test database helper                                                             |
| `packages/ingest`                   | ATS adapters behind one `fetch()` / `normalize()` interface                                                      |
| `packages/search`                   | Search, job, company and landing-page queries; description sanitizer                                             |
| `packages/members`                  | Saved jobs and searches, alert runner, profiles, public cards                                                    |
| `packages/employers`                | Company claims, direct posts, role insights and matching, pipeline, conversations, team seats, match alerts      |
| `packages/planning`                 | Samepath for employers: teams, staffing needs, budget lines, WFM forecasts, FP&A analytics, supply counts        |
| `packages/mcp`                      | MCP server for AI assistants: tools, API keys, plans and usage metering ([docs](docs/mcp.md))                    |
| `packages/admin`                    | Review, reports, sources, duplicates, removals                                                                   |
| `packages/email`                    | Resend or local-outbox delivery, email templates                                                                 |
| `packages/ops`                      | Rate limits, PostHog events, Sentry error reports                                                                |
| `tools/ats-spike`, `tools/loadtest` | Feed coverage spike; load test                                                                                   |
| `docs`                              | ADRs, [runbook](docs/runbook.md), [security review](docs/security-review.md), [performance](docs/performance.md) |

## Getting started

Requires Node 22, pnpm 10 and Postgres 16.

```sh
pnpm install
cp .env.example .env                       # point DATABASE_URL at a local Postgres, set AUTH_SECRET
pnpm db:migrate                            # create the schema
pnpm --filter @samepath/worker demo        # offline demo data on .example domains
#   or real data: pnpm --filter @samepath/worker seed && pnpm --filter @samepath/worker ingest
pnpm --filter @samepath/web dev            # http://localhost:3000
```

Without `RESEND_API_KEY`, sign-in links and alert emails are written to `.data/outbox` as JSON files.
Make yourself an admin with `pnpm --filter @samepath/worker admin you@example.com` after signing in once.

## Quality bar

CI runs on every pull request: Prettier, ESLint (strict type-checked, jsx-a11y), `tsc`, unit and database
tests with an 80% coverage floor, a migration drift check, Playwright end-to-end tests with axe
(WCAG 2.2 AA) on desktop and mobile in both themes, cross-role journeys, Lighthouse budgets (LCP < 2.5 s
on mobile, accessibility 100) on the main pages, a dependency audit, a secret scan and Semgrep.

Deploying: see [the runbook](docs/runbook.md) (Render for the site, scheduled GitHub Actions for background jobs, Neon for Postgres, Cloudflare DNS).
