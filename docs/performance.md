# Performance

Measured 28 November 2026 against a local production build (`next start`, one Node process, 4 vCPU)
and Postgres 16 holding the live import: 11,515 jobs from 68 boards, 8,431 open and listed.

## Quality bar

| Target                          | Result                                                                                                |
| ------------------------------- | ----------------------------------------------------------------------------------------------------- |
| Search p95 < 300 ms server-side | **82 ms** p95 across 250 queries in the search benchmark (`pnpm --filter @samepath/search bench`)     |
| LCP < 2.5 s on mobile 4G        | **0.6–0.9 s** on all nine audited pages (Lighthouse, mobile throttling, median of 3 runs)             |
| Core Web Vitals "good"          | CLS ≤ 0.003, TBT 103–175 ms on every audited page                                                     |
| Accessibility                   | Lighthouse **100** on every audited page; axe (WCAG 2.2 AA) clean on every page in both themes in e2e |

## Lighthouse (median of 3, mobile)

| Page                             | Performance | Accessibility | LCP   | TBT    |
| -------------------------------- | ----------- | ------------- | ----- | ------ |
| `/`                              | 99          | 100           | 0.6 s | 141 ms |
| `/jobs`                          | 99          | 100           | 0.6 s | 117 ms |
| `/jobs?q=engineer&remote=remote` | 99          | 100           | 0.7 s | 106 ms |
| Job page (Lever listing)         | 98          | 100           | 0.9 s | 175 ms |
| `/companies/stripe.com`          | 98          | 100           | 0.6 s | 151 ms |
| `/companies`                     | 99          | 100           | 0.7 s | 139 ms |
| `/browse`                        | 99          | 100           | 0.8 s | 111 ms |
| `/employers`                     | 99          | 100           | 0.8 s | 118 ms |
| `/privacy`                       | 99          | 100           | 0.8 s | 103 ms |

Fixes made while measuring: the cookie notice rendered only after hydration and became the LCP element
at 2.6 s, so it is now server-rendered and hidden before first paint once dismissed; only the Fraunces
weight in use is loaded and DM Mono is no longer preloaded; headings now step in order on result pages;
lists wrapped in `<div>`s by some feeds are unwrapped by the sanitizer.

## Load test (`tools/loadtest`, mixed search and job pages)

| Concurrency | Throughput | Errors | Search p50 / p95 / p99 | Job page p50 / p95 / p99 |
| ----------- | ---------- | ------ | ---------------------- | ------------------------ |
| 20          | 91 req/s   | 0      | 199 / 299 / 357 ms     | 227 / 317 / 381 ms       |
| 50          | 93 req/s   | 0      | 377 / 500 / 665 ms     | 705 / 826 / 901 ms       |

One Node process saturates at about 92 requests a second on this machine; beyond that, latency is
queueing, not the database. Production scales out across instances (Vercel functions), so this is
per-instance capacity. Search queries themselves stay under 100 ms; most of each request is rendering.

Re-run with:

```sh
pnpm --filter @samepath/web build && DATABASE_URL=… pnpm --filter @samepath/web start --port 3300
node tools/loadtest/load.mjs http://localhost:3300 30 20
```

## When to revisit

Move search to Typesense (ADR 0003) when open jobs pass ~500K or search p95 exceeds 300 ms for 7 days.
Cache landing-page and company results at the edge if traffic outgrows a few instances.
