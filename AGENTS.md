# AGENTS.md

## Agent skills

### Issue tracker

Issues live in local markdown under `.scratch/<feature>/`. See `docs/agents/issue-tracker.md`.

### Triage labels

Use the five default triage labels. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: root `GLOSSARY.md` and `docs/adr/`. Before exploring, read `docs/agents/domain.md`.

## Database schema

Keep one migration: regenerate `0000_initial.sql` in place (keep journal `when`, snapshot `id`); `ALTER` the dev DB by hand and update the hash in `drizzle.__drizzle_migrations`.

## Verification

- Verify changes with type checking, linting, and real code execution.
- Agent-written programmatic tests are throwaway unless explicitly requested otherwise.
