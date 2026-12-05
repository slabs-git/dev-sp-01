# 0003. Search: Postgres full-text + trigram at launch

- Status: Accepted
- Date: 2026-11-27

## Context

Launch volume is in the tens of thousands of jobs (the Phase 0 spike pulled 11,513 from 68 boards). The
quality bar requires search p95 under 300 ms server-side.

## Decision

- `jobs.search_vector` is a generated `tsvector` column: title weighted A, description text weighted C, with a GIN index.
- `pg_trgm` GIN index on `normalized_title` for typo-tolerant title matching.
- Filters (salary, remote type, seniority, posted date, company) are plain indexed columns.
- Application code talks to search through one interface, so the engine can be swapped later.

## Consequences

- No extra service to run or keep in sync; search is always consistent with Postgres.
- Move to Typesense when either trigger fires: more than ~500K open jobs, or search p95 over 300 ms for 7 days.
