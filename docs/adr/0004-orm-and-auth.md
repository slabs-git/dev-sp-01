# 0004. Drizzle ORM and Auth.js

- Status: Accepted
- Date: 2026-11-27

## Context

We need typed database access, reviewable SQL migrations, and sign-in by email magic link and Google.
Search relies on Postgres features (generated columns, GIN and trigram indexes) that an ORM must not hide.

## Decision

- **Drizzle** for schema, queries and migrations. Migrations are generated SQL files, committed and reviewed.
  CI fails if the schema and the committed migrations drift.
- **Auth.js** with the Drizzle adapter, storing users, accounts, sessions and verification tokens in our Postgres.

## Consequences

- No per-user auth fees and no third party holding user records.
- We own auth UI and email delivery (through Resend or Postmark), and must keep Auth.js updated.
