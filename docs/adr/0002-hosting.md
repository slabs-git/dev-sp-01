# 0002. Hosting: Vercel + Render + Neon

- Status: Accepted
- Date: 2026-11-27

## Context

The plan asks for managed services everywhere, push-to-deploy and previews per pull request. Search traffic
(SEO) is the main growth channel, so server-rendered pages must be fast worldwide.

## Decision

- **Web**: Next.js on Vercel. Preview deployment per PR.
- **API and workers**: Render (web service + background worker), deployed from `main`.
- **Postgres**: Neon, with a branch per preview environment.
- Secrets live in each platform's secret store; nothing secret in the repository (`.env` is git-ignored).

## Consequences

- No servers to patch. Three dashboards to watch instead of one.
- Neon branching gives every preview its own database copy.
- Revisit if monthly infrastructure cost passes the plan's revenue gate, or if we need data residency outside the US.

## Update 2026-12-05: background jobs on GitHub Actions

Before launch we moved the background jobs from an always-on Render worker to scheduled GitHub Actions
(`.github/workflows/jobs.yml`). The repository is public, so the runs are free; the Render worker would
have cost about $8 a month, and by polling the queue around the clock it would also have kept Neon
awake past the free plan's compute hours. The jobs only run a few times a day, so nothing needs to stay
up between them. `render.yaml` stays as the fallback if runs get too long or need tighter timing.
