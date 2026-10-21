# Packages

Paths and commands below are relative to `backend/`.

Each folder under `src/packages/` is a deep module: a small interface over hidden implementation.

```
src/packages/<name>/
  index.ts   ← entry point (public); a package may have several root files
  lib/       ← implementation (private)
  tests/     ← tests + fixtures (private)
```

**Entry-point boundary.** Code outside a package imports only its root files, never anything in a subfolder. Prefer several small entry points over one barrel `index.ts` that re-exports a subtree.

**Intra-package freedom.** A package's own files import each other freely.

**Tests through entry points.** Files in `tests/` import package entry points and their own fixtures only, never internals.

**Evals through entry points.** `evals/` (optional) holds a package's promptfoo eval: `promptfooconfig.yaml`, `provider.ts` (calls the package's entry point), `tests.ts` (loads inputs from `data/`, see `src/lib/eval-data.ts`) and judge rubrics. Evals on synthetic inputs may instead commit them as `evals/cases/<case>/` (Markdown inputs plus a promptfoo `test.yaml`); never commit real resumes. Eval files run in Node under promptfoo: no `Bun.*`. Run with `bun run eval:<package>`; view results with `bun run eval:view`.

**No cycles.**

## Layers

`src/<app>/` (app) → `src/packages/*` → `src/lib/` (infra). Dependencies point down only: `src/lib` imports no packages or app code; packages import no app code.

Packages may also have dependency layers; `.dependency-cruiser.cjs` is the source of truth.

- Layer 5: `api`
- Layer 4: `restate-endpoint`
- Layer 3: `usecase-v0`, `profile`, `job-processing`
- Layer 2: `match-store`
- Layer 1: `matching-core`, `crawler`
- Layer 0: `db`, `eventbus`, `structured-candidate`, `structured-candidate-v0`, `structured-job`, `classify`, `crawler-core`, `pdf-to-markdown`

Package imports point down only, with layer skipping allowed and no peer imports.
Package tests are exempt from layer restrictions.

Check: `bun run lint:boundaries` (part of `bun run check`).
