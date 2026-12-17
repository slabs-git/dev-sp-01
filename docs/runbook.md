# Runbook

How to deploy, operate and fix samepath. Commands run from the repository root unless noted.

## Architecture in one paragraph

`apps/web` (Next.js) serves every page and form, as a Render web service (`render.yaml`, Virginia). `apps/worker`'s jobs run on a timetable in
GitHub Actions (`.github/workflows/jobs.yml`, free on a public repository; see "Background jobs" below):
ingestion of every ATS board every 6 hours, alert emails (daily 14:07 UTC, weekly Mondays
14:13 UTC) and daily pruning. Both talk to one Postgres (Neon), which also holds the job queue, rate
limits and sessions. Email goes through Resend. PostHog and Sentry are optional.

## Environment variables

| Variable                                   | Web | Worker | Notes                                                                     |
| ------------------------------------------ | --- | ------ | ------------------------------------------------------------------------- |
| `DATABASE_URL`                             | yes | yes    | Neon pooled connection string                                             |
| `DATABASE_URL_UNPOOLED`                    | yes | opt    | Neon direct connection; used for migrations                               |
| `DATABASE_POOL_MAX`                        | opt | opt    | Connections per process (default 10); 5 is plenty for one Render instance |
| `NEXT_PUBLIC_SITE_URL`                     | yes | yes    | e.g. `https://samepath.io`; used in links, sitemap, emails                |
| `AUTH_SECRET`                              | yes | yes    | `openssl rand -base64 32`; signs sessions                                 |
| `ALERTS_SECRET`                            | yes | yes    | Signs unsubscribe links; must match on both. Falls back to `AUTH_SECRET`  |
| `RESEND_API_KEY`, `EMAIL_FROM`             | yes | yes    | Without a key, mail goes to `MAIL_OUTBOX_DIR` instead of being sent       |
| `AUTH_GOOGLE_ID`, `AUTH_GOOGLE_SECRET`     | yes | –      | Optional; turns on Google sign-in                                         |
| `AUTH_LINKEDIN_ID`, `AUTH_LINKEDIN_SECRET` | yes | –      | Optional; turns on LinkedIn sign-in                                       |
| `AUTH_TWITTER_ID`, `AUTH_TWITTER_SECRET`   | yes | –      | Optional; turns on X sign-in                                              |
| `RAW_DIR`                                  | –   | yes    | Raw feed payloads; only kept for the length of a scheduled job run        |
| `SENTRY_DSN`, `SENTRY_ENVIRONMENT`         | yes | yes    | Optional error reporting                                                  |
| `POSTHOG_KEY`, `POSTHOG_HOST`              | yes | –      | Optional server-side analytics                                            |
| `RATE_LIMIT_<NAME>`                        | yes | –      | Optional overrides, e.g. `RATE_LIMIT_SIGNINPERIP=50`                      |

Missing `DATABASE_URL`, `AUTH_SECRET`, `NEXT_PUBLIC_SITE_URL` or `RESEND_API_KEY` is logged as
`[config] missing environment variables` when a production server starts. Without `RESEND_API_KEY`,
production refuses to send mail (sign-in fails loudly) unless `MAIL_OUTBOX_DIR` is set on purpose.

## First deploy

DNS for samepath.io is on Cloudflare. Records that point at Render must be **DNS only** (grey cloud):
Cloudflare's proxy gets in the way of Render issuing the HTTPS certificate.

1. **Database:** create a Neon project (Postgres 16) in AWS us-east-1, next to the site (Render's
   Virginia region); a cross-region database adds latency to every query. Copy both the pooled and the
   direct connection strings.
2. **Email:** in Resend, add samepath.io, put its SPF, DKIM and DMARC records in Cloudflare (DNS only)
   and create an API key.
3. **Site:** in Render, New → Blueprint → this repository. It reads `render.yaml` and asks for the
   secrets marked `sync: false` (at least `DATABASE_URL`, `DATABASE_URL_UNPOOLED`, `RESEND_API_KEY`).
   `AUTH_SECRET` and `ALERTS_SECRET` are generated. The first deploy builds, runs `pnpm db:migrate`
   (pre-deploy command), then starts the site on its onrender.com URL.
4. **Domain:** `render.yaml` adds samepath.io and www.samepath.io to the service. In Cloudflare, add the
   records Render shows under the service's Settings → Custom Domains (DNS only), then click Verify.
5. **Background jobs:** in GitHub, Settings → Secrets and variables → Actions, add `DATABASE_URL`
   (Neon's direct connection), `NEXT_PUBLIC_SITE_URL`, `AUTH_SECRET` and `ALERTS_SECRET` (copy both from
   Render) and `RESEND_API_KEY`; optionally `EMAIL_FROM`, `SENTRY_DSN` and the `VAPID_*` keys. Until
   `DATABASE_URL` is set, scheduled runs skip.
6. **Seed and first import:** from a shell with `DATABASE_URL` set to production, run
   `pnpm --filter @samepath/worker seed`, then `pnpm --filter @samepath/worker ingest` (expect 30 to 60
   minutes for the roughly 500 seed boards; or run "ingest" from the Actions tab, which allows 75 minutes). After that, the scheduled `ingest` keeps listings fresh.
7. **Google sign-in (optional):** OAuth client of type "Web application", redirect URI
   `<NEXT_PUBLIC_SITE_URL>/api/auth/callback/google`; set `AUTH_GOOGLE_ID` and `AUTH_GOOGLE_SECRET` in Render.
   **LinkedIn (optional):** a LinkedIn developer app with the "Sign In with LinkedIn using OpenID
   Connect" product, redirect URL `<NEXT_PUBLIC_SITE_URL>/api/auth/callback/linkedin`; set
   `AUTH_LINKEDIN_ID` and `AUTH_LINKEDIN_SECRET`. **X (optional):** an X developer app with OAuth 2.0
   (type "Web App") and "Request email from users" turned on, callback URI
   `<NEXT_PUBLIC_SITE_URL>/api/auth/callback/twitter`; set `AUTH_TWITTER_ID` and `AUTH_TWITTER_SECRET`
   (the OAuth 2.0 client ID and secret). Each button shows only once its keys are set. Username and
   password sign-in needs no setup.
8. **Admin:** sign in once on the site, then `pnpm --filter @samepath/worker admin you@example.com`.
9. **Monitoring:** Sentry alert rule on new issues; an uptime check on `/robots.txt` (every 5 to 10
   minutes is enough). Don't point a frequent check at `/`, `/jobs` or other pages that query the
   database: each check wakes Neon, and a check every 5 minutes keeps it awake around the clock
   (about 180 compute hours a month, past the free plan's 100). Database errors still show in Sentry. Submit `<site>/sitemap.xml` in Google Search Console.

## Routine deploys

Merging to `main` deploys the site (Render auto-deploy), and the next scheduled job run uses the new code (lint, typecheck, unit and database tests, e2e with
axe, Lighthouse budgets, security scans). Migrations run as Render's pre-deploy command, after the build and before
the new version takes traffic; a failed migration cancels the deploy. An advisory lock makes concurrent
runs take turns, and a 15-second `lock_timeout` stops a migration from queueing behind live traffic.
Migrations must stay additive (add columns and tables; drop only in a later release), because the
previous release keeps serving until each deploy finishes. Build an index on a large table with
`create index concurrently` by hand first, then commit the migration with `if not exists`.

There are no preview deployments: pull requests are checked by CI only. If you turn on Render's preview
environments later, give each one its own Neon branch; never point a preview at the production database.

To add a migration: change `packages/db/src/schema.ts`, run `pnpm db:generate`, review the SQL in
`packages/db/drizzle/`, commit both. CI fails if the schema and migrations drift.

## Background jobs

`.github/workflows/jobs.yml` runs one worker CLI command per scheduled time, on the same timetable as
the long-running worker (`apps/worker/src/main.ts`): `ingest` every 6 hours, `notify` at 12:37 UTC,
`alerts daily` at 14:07, `alerts weekly` Mondays 14:13, `prune` at 04:43. Nothing runs between jobs,
so Neon's database can sleep and stays inside the free compute allowance. Caveats: GitHub can start a
scheduled run several minutes late; raw feed payloads are not kept between runs (the Render disk kept
them for 30 days, for debugging only); and GitHub turns schedules off after 60 days without a commit
to the repository, emailing the owner first (re-enable from the Actions tab). A run that fails, such
as every feed failing at once, shows red and GitHub emails you.

If runs get too long or need tighter timing, `apps/worker/src/main.ts` is a long-running worker with
the same schedule: deploy it as a Render background worker (about $7 a month) with
`pnpm --filter @samepath/worker start`, and delete the schedule from `jobs.yml` so alerts aren't sent twice.

## Everyday operations

| Task                  | How                                                                                                                                        |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| Review direct posts   | `/admin?tab=review` (aim: within one business day)                                                                                         |
| Act on reports        | `/admin?tab=reports`                                                                                                                       |
| Add companies         | Append to `data/seeds/companies.csv` (check with `pnpm --filter @samepath/ats-spike discover`), then `pnpm --filter @samepath/worker seed` |
| Pause a noisy feed    | `/admin?tab=sources` → Pause                                                                                                               |
| Run a job now (cloud) | GitHub → Actions → "Scheduled jobs" → Run workflow, pick the job                                                                           |
| Run ingestion now     | `pnpm --filter @samepath/worker ingest [greenhouse:stripe …]`                                                                              |
| Send alerts now       | `pnpm --filter @samepath/worker alerts daily` (safe to repeat: sent searches aren't due again)                                             |
| Grant or revoke admin | `pnpm --filter @samepath/worker admin <email> [--revoke]`                                                                                  |
| Check data quality    | `/admin` overview: duplicate rate (< 2%), failing sources, open jobs                                                                       |

## Incidents

**Site down or erroring.** Check the service's Events and Logs in Render, and Sentry. If the latest
deploy is the cause, use "Rollback" on the previous deploy in Render's Events list. Database problems show as 500s on
every page: check Neon's status and connection limits.

**Ingestion failing.** `/admin?tab=sources` shows failing feeds worst-first. One feed: the company
probably renamed its board slug or left that ATS; fix the seed row or pause it. Every feed at once:
check the "Scheduled jobs" runs in GitHub Actions (network, or the database). Jobs are only closed after 24 hours unseen,
so a few hours of failure never empties the board.

**Alert emails not arriving.** Check Resend's dashboard for bounces and the "Scheduled jobs" logs for
`alerts daily: … failed`. A failed send leaves the search due, so the next run retries it. If a run was
missed, run `alerts daily` by hand.

**Spam or scam posts.** Remove the listing from the report (`Remove listing` resolves every report on
it). For a bad actor company: remove its listings, and revoke membership in the database
(`delete from company_members where company_id = …`). Rate limits cap direct posts at 20 per company
per day.

**Rate limits too tight or too loose.** Override per limit with `RATE_LIMIT_<NAME>` in Render and
redeploy; defaults are in `packages/ops/src/rate-limit.ts`.

## Backups and restore

Neon keeps point-in-time history (7 days on the free tier, 30 on paid). To restore, create a branch
at a timestamp before the incident, check it, then point `DATABASE_URL` at it in Render and in the GitHub Actions secrets.
Practice this once a quarter on a staging branch (the plan's "quarterly restore drill").

## Data requests

People download and delete their own data from `/account`. For requests by email, sign in as the
admin, look the person up by email in the database, and use the same code paths
(`exportUserData`, `deleteUser` in `apps/web/lib/account.ts`). Respond within 30 days.
