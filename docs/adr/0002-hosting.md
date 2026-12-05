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
