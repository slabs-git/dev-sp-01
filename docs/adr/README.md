# Architecture decision records

One file per significant decision, numbered in order. Status is one of Proposed, Accepted, Superseded.
Copy `0000-template.md` to add one. Decisions change by adding a new record that supersedes the old.

| #                                   | Decision                                                               | Status   |
| ----------------------------------- | ---------------------------------------------------------------------- | -------- |
| [0001](0001-typescript-monorepo.md) | TypeScript monorepo with pnpm + Turborepo                              | Accepted |
| [0002](0002-hosting.md)             | Vercel (web) + GitHub Actions jobs + Neon (Postgres); Render optional  | Accepted |
| [0003](0003-search.md)              | Postgres full-text + trigram search at launch                          | Accepted |
| [0004](0004-orm-and-auth.md)        | Drizzle ORM and Auth.js                                                | Accepted |
| [0005](0005-listing-freshness.md)   | Freshness means "still live in the source", not "posted < 45 days ago" | Proposed |
