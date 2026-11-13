# AGENTS.md

## Coding standards

Read `CODING_STANDARDS.md` before writing or reviewing TypeScript/Effect code.

## Docs

Do not create or edit README files unless asked.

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

## Workspace

Backend code, configuration, `.env` and data live in `backend/`; shared scripts and scratch files live in root `scripts/` and `.scratch/`.

Inside an Ultimate worktree (`~/.ultimate/projects/…/worktrees/…`), use plain `git` instead of `but`: running `but` there adopts it into the GitButler workspace. Ultimate's lander lands it on `master`.

## Dev processes

Dev servers (`frontend:dev`, `api:serve`, `restate:serve`) run in Herdr tab `run`, one pane each. Read, restart and debug them there with `herdr pane`; reuse those panes for every server run. Restart a pane after `package.json#imports` changes: `bun --watch` misses them.

## Database migrations

Keep one migration: regenerate `<timestamp>_initial/{migration.sql,snapshot.json}` in place, preserving the folder name and snapshot `id`. Apply dev DB changes with reviewed `ALTER`s, never recreation; back up schema and migration metadata first. Update `drizzle.__drizzle_migrations.hash` to the SQL SHA-256; preserve its `id`, `created_at`, `name` (the folder name), and `applied_at`. RC tracks applied migrations by `name`, not hash or timestamp; verify `db:migrate` is a no-op after reconciliation.

## Landing

Land with `but merge <branch>` (use `--no-ff` if there are more than one commit); never raw `git push`.

## Verification

- Verify changes with type checking, linting, real code execution, and/or HTTP.
- In any worktree, verify only with type checks, linting and smoke runs. For full e2e, first move the branch into the main checkout's GitButler workspace (`gitbutler/workspace`) and verify there.
- Use an isolated browser session for verification. Attach to shared Chrome via CDP only when the user explicitly requests it.
- Agent-written programmatic tests are throwaway unless explicitly requested otherwise.

## Decisions

- Unsure: read more code; decide routine details within approved scope. Ask only non-obvious trade-offs or needed authorization, w/ short options; name the issue/task + practical consequence, not just an issue number or jargon.
