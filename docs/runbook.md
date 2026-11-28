# Runbook

How to deploy, operate and fix samepath. Commands run from the repository root unless noted.

## Architecture in one paragraph

`apps/web` (Next.js) serves every page and form, on Vercel. `apps/worker` (Node + pg-boss) runs on
Render: ingestion of every ATS board every 6 hours, alert emails (daily 14:07 UTC, weekly Mondays
14:13 UTC) and daily pruning. Both talk to one Postgres (Neon), which also holds the job queue, rate
limits and sessions. Email goes through Resend. PostHog and Sentry are optional.

## Environment variables

| Variable                               | Web | Worker | Notes                                                                    |
| -------------------------------------- | --- | ------ | ------------------------------------------------------------------------ |
| `DATABASE_URL`                         | yes | yes    | Neon pooled connection string                                            |
| `NEXT_PUBLIC_SITE_URL`                 | yes | yes    | e.g. `https://samepath.io`; used in links, sitemap, emails               |
| `AUTH_SECRET`                          | yes | yes    | `openssl rand -base64 32`; signs sessions                                |
| `ALERTS_SECRET`                        | yes | yes    | Signs unsubscribe links; must match on both. Falls back to `AUTH_SECRET` |
| `RESEND_API_KEY`, `EMAIL_FROM`         | yes | yes    | Without a key, mail goes to `MAIL_OUTBOX_DIR` instead of being sent      |
| `AUTH_GOOGLE_ID`, `AUTH_GOOGLE_SECRET` | yes | –      | Optional; turns on Google sign-in                                        |
| `RAW_DIR`                              | –   | yes    | Raw feed payloads, 30-day retention (`/var/data/raw` on Render's disk)   |
| `SENTRY_DSN`, `SENTRY_ENVIRONMENT`     | yes | yes    | Optional error reporting                                                 |
| `POSTHOG_KEY`, `POSTHOG_HOST`          | yes | –      | Optional server-side analytics                                           |
| `RATE_LIMIT_<NAME>`                    | yes | –      | Optional overrides, e.g. `RATE_LIMIT_SIGNINPERIP=50`                     |

## First deploy

1. **Database:** create a Neon project (Postgres 16) and copy the pooled connection string.
2. **Email:** in Resend, verify the sending domain (SPF, DKIM, DMARC records) and create an API key.
3. **Worker:** in Render, "New Blueprint" from this repository (`render.yaml`), then set the secrets.
   Its build runs `pnpm db:migrate`, so the schema is created on first deploy.
4. **Seed and first import** (from a shell with `DATABASE_URL` set to production):
   `pnpm --filter @samepath/worker seed`, then `pnpm --filter @samepath/worker ingest`
   (about 20 seconds for the 68 seed boards).
5. **Web:** in Vercel, import the repository with root directory `apps/web` (`vercel.json` holds the
   monorepo build commands) and set the web variables. Add the domain.
6. **Google sign-in (optional):** OAuth client of type "Web application", redirect URI
   `<NEXT_PUBLIC_SITE_URL>/api/auth/callback/google`.
7. **Admin:** sign in once on the site, then `pnpm --filter @samepath/worker admin you@example.com`.
8. **Monitoring:** Sentry alert rule on new issues; an uptime check on `/` and `/jobs` every minute.
   Submit `<site>/sitemap.xml` in Google Search Console.

## Routine deploys

Merging to `main` deploys both apps once CI is green (lint, typecheck, unit and database tests, e2e with
axe, Lighthouse budgets, security scans). Migrations run in the worker's build and must stay additive
(add columns and tables; drop only in a later release), because Vercel can finish deploying the web app
before the worker build applies them.

To add a migration: change `packages/db/src/schema.ts`, run `pnpm db:generate`, review the SQL in
`packages/db/drizzle/`, commit both. CI fails if the schema and migrations drift.

## Everyday operations

| Task                  | How                                                                                                                                             |
| --------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| Review direct posts   | `/admin?tab=review` (aim: within one business day)                                                                                              |
| Act on reports        | `/admin?tab=reports`                                                                                                                            |
| Add companies         | Append to `data/seeds/tech-companies.csv` (check with `pnpm --filter @samepath/ats-spike discover`), then `pnpm --filter @samepath/worker seed` |
| Pause a noisy feed    | `/admin?tab=sources` → Pause                                                                                                                    |
| Run ingestion now     | `pnpm --filter @samepath/worker ingest [greenhouse:stripe …]`                                                                                   |
| Send alerts now       | `pnpm --filter @samepath/worker alerts daily` (safe to repeat: sent searches aren't due again)                                                  |
| Grant or revoke admin | `pnpm --filter @samepath/worker admin <email> [--revoke]`                                                                                       |
| Check data quality    | `/admin` overview: duplicate rate (< 2%), failing sources, open jobs                                                                            |

## Incidents

**Site down or erroring.** Check Vercel's deployment status and Sentry. If the latest deploy is the
cause, use Vercel's "Instant Rollback" to the previous deployment. Database problems show as 500s on
every page: check Neon's status and connection limits.

**Ingestion failing.** `/admin?tab=sources` shows failing feeds worst-first. One feed: the company
probably renamed its board slug or left that ATS; fix the seed row or pause it. Every feed at once:
check the worker logs on Render (network, or the database). Jobs are only closed after 24 hours unseen,
so a few hours of failure never empties the board.

**Alert emails not arriving.** Check Resend's dashboard for bounces and the worker logs for
`alerts daily: … failed`. A failed send leaves the search due, so the next run retries it. If a run was
missed, run `alerts daily` by hand.

**Spam or scam posts.** Remove the listing from the report (`Remove listing` resolves every report on
it). For a bad actor company: remove its listings, and revoke membership in the database
(`delete from company_members where company_id = …`). Rate limits cap direct posts at 20 per company
per day.

**Rate limits too tight or too loose.** Override per limit with `RATE_LIMIT_<NAME>` in Vercel and
redeploy; defaults are in `packages/ops/src/rate-limit.ts`.

## Backups and restore

Neon keeps point-in-time history (7 days on the free tier, 30 on paid). To restore, create a branch
at a timestamp before the incident, check it, then point `DATABASE_URL` at it in Vercel and Render.
Practice this once a quarter on a staging branch (the plan's "quarterly restore drill").

## Data requests

People download and delete their own data from `/account`. For requests by email, sign in as the
admin, look the person up by email in the database, and use the same code paths
(`exportUserData`, `deleteUser` in `apps/web/lib/account.ts`). Respond within 30 days.
