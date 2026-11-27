# 0001. TypeScript monorepo with pnpm + Turborepo

- Status: Accepted
- Date: 2026-11-27

## Context

samepath is a job board and, later, a block-based resume builder. Both need one skill taxonomy and one
profile model. The team is a solo founder, so the stack must be familiar and cheap to operate.

## Decision

- One repository: `apps/*` (web, later api and workers), `packages/*` (core, db, ingest, later taxonomy and
  matching), `tools/*` (one-off scripts such as the ATS spike).
- pnpm workspaces for installs, Turborepo for task caching and ordering.
- TypeScript in strict mode everywhere (`noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`), Zod at
  every boundary where data enters the system (feeds, API requests).
- Node 22 LTS.

## Consequences

- Shared types between the job board and the resume builder from day one.
- TypeScript 7 (the native port) is out, but typescript-eslint does not support it yet; we pin `~6.0` until it does.
