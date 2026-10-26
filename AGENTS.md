# AGENTS.md

## Workspace

Backend code, configuration, `.env` and data live in `backend/`; shared scripts and scratch files live in root `scripts/` and `.scratch/`.
Run backend commands there; root package scripts forward to that workspace.
Domain docs and agent skills remain at repository root.

Use native `package.json#imports` (`#...`) for workspace-internal absolute imports;
cross-workspace imports use package exports (`@repo/backend/...`), not TypeScript path aliases.

## Dev processes

Dev servers (`frontend:dev`, `api:serve`, `restate:serve`) run in Herdr tab `run`, one pane each. Read, restart and debug them there with `herdr pane`; reuse those panes for every server run. Restart a pane after `package.json#imports` changes: `bun --watch` misses them.

## Agent skills

### Issue tracker

Issues and specs live in GitHub Issues at `t0ster/resume-match`. See `docs/agents/issue-tracker.md`.

### Triage labels

Use the five default triage labels. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: root `GLOSSARY.md` and `docs/adr/`. Before exploring, read `docs/agents/domain.md`.

### Review and triage

Read `.out-of-scope/` for rejected concepts and reasons before raising findings.

## Database schema

Schema exports tables only; persistence types stay private.

Keep one migration: regenerate `<timestamp>_initial/{migration.sql,snapshot.json}` in place, preserving the folder name and snapshot `id`. Apply dev DB changes with reviewed `ALTER`s, never recreation; back up schema and migration metadata first. Update `drizzle.__drizzle_migrations.hash` to the SQL SHA-256; preserve its `id`, `created_at`, `name` (the folder name), and `applied_at`. RC tracks applied migrations by `name`, not hash or timestamp; verify `db:migrate` is a no-op after reconciliation.

## Verification

- Verify changes with type checking, linting, and real code execution.
- Agent-written programmatic tests are throwaway unless explicitly requested otherwise.
