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

Issues live in local markdown under `.scratch/<feature>/`. See `docs/agents/issue-tracker.md`.

### Triage labels

Use the five default triage labels. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: root `GLOSSARY.md` and `docs/adr/`. Before exploring, read `docs/agents/domain.md`.

## Database schema

Schema exports tables only; persistence types stay private. When changing schema or database adapters, follow `docs/adr/0004-database-schema-owns-private-persistence-types.md`.

Keep one migration: regenerate `0000_initial.sql` in place (keep journal `when`, snapshot `id`); `ALTER` the dev DB by hand and update the hash in `drizzle.__drizzle_migrations`.

## Verification

- Verify changes with type checking, linting, and real code execution.
- Agent-written programmatic tests are throwaway unless explicitly requested otherwise.
