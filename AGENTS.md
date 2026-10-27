# AGENTS.md

## Agent skills

### Issue tracker

Issues and specs live in GitHub Issues at `t0ster/resume-match`. See `docs/agents/issue-tracker.md`.

### Triage labels

Use the five default triage labels. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: root `GLOSSARY.md` and `docs/adr/`. Before exploring, read `docs/agents/domain.md`.

### Review and triage

Read `.out-of-scope/` for rejected concepts and reasons before raising findings.

## External source context

`.external.json` lists local source checkout paths.

- `dependencies`: source code of dependencies used by this project.
- `references`: open-source projects to consult for patterns and best practices.

For `dependencies`:

- Use dependency checkouts as read-only reference material when working with related libraries
- Prefer examples and patterns from the local source code over generated guesses or web search results
- Do not edit files in dependency checkouts unless explicitly asked
- Do not import from dependency checkouts - application code should continue importing from normal package dependencies

When writing Effect code, inspect the Effect dependency checkout for examples of idiomatic usage, tests, module structure, and API design. Treat it as the source of truth for Effect patterns.

Always read `LLMS.md` in the Effect dependency checkout before writing any Effect code.

## Workspace

Backend code, configuration, `.env` and data live in `backend/`; shared scripts and scratch files live in root `scripts/` and `.scratch/`.

## Dev processes

Dev servers (`frontend:dev`, `api:serve`, `restate:serve`) run in Herdr tab `run`, one pane each. Read, restart and debug them there with `herdr pane`; reuse those panes for every server run. Restart a pane after `package.json#imports` changes: `bun --watch` misses them.

## Database schema

Schema exports tables only; persistence types stay private.

Keep one migration: regenerate `<timestamp>_initial/{migration.sql,snapshot.json}` in place, preserving the folder name and snapshot `id`. Apply dev DB changes with reviewed `ALTER`s, never recreation; back up schema and migration metadata first. Update `drizzle.__drizzle_migrations.hash` to the SQL SHA-256; preserve its `id`, `created_at`, `name` (the folder name), and `applied_at`. RC tracks applied migrations by `name`, not hash or timestamp; verify `db:migrate` is a no-op after reconciliation.

## Verification

- Verify changes with type checking, linting, and real code execution.
- Agent-written programmatic tests are throwaway unless explicitly requested otherwise.
