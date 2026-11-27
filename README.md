# samepath

Tech jobs that are real, recent and show their pay. A job board fed by public hiring-system (ATS) feeds and
direct employer posts, matched against structured, block-based profiles.

The plan lives in the "Job Board Build Plan" doc. This repository is in **Phase 0**: the foundation and
spikes, with no product features yet.

## Layout

| Path              | What it is                                                                                        |
| ----------------- | ------------------------------------------------------------------------------------------------- |
| `apps/web`        | Next.js site (server-rendered, CSP headers, axe + Lighthouse checks)                              |
| `packages/core`   | Shared job model (Zod), title normalization, fingerprints, salary/remote/seniority parsing        |
| `packages/db`     | Drizzle schema for the full data model, SQL migrations, Postgres client                           |
| `packages/ingest` | One adapter per ATS behind a common `fetch()` / `normalize()` interface: Greenhouse, Lever, Ashby |
| `tools/ats-spike` | Phase 0 spike: verifies seed boards, measures field coverage                                      |
| `data/seeds`      | Seed list of tech companies and their ATS board slugs                                             |
| `docs/adr`        | Architecture decision records                                                                     |
| `docs/spikes`     | Spike reports                                                                                     |

## Getting started

Requires Node 22, pnpm 10 and Postgres 16.

```sh
pnpm install
cp .env.example .env              # point DATABASE_URL at a local Postgres
pnpm db:migrate                   # create the schema
pnpm test                         # unit + DB integration tests
pnpm --filter @samepath/web dev   # http://localhost:3000
```

Spike scripts:

```sh
pnpm --filter @samepath/ats-spike discover   # re-check candidate boards, rewrite data/seeds/tech-companies.csv
pnpm spike                                   # pull every seed board, write docs/spikes/ats-coverage.md
```

## Quality bar in CI

Every pull request runs: Prettier, ESLint (strict type-checked, jsx-a11y as errors), `tsc`, unit and
integration tests with an 80% coverage floor on core packages, a migration drift check, Playwright
end-to-end tests with axe (WCAG 2.2 AA) on desktop and mobile, Lighthouse budgets (LCP < 2.5 s on mobile,
accessibility 100), a dependency audit, a secret scan and Semgrep (OWASP Top 10).

A pre-commit hook runs ESLint and Prettier on staged files. Pull requests follow the template's definition of done.
