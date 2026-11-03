# Packages

Paths and commands below are relative to `backend/`.

Each package under `src/packages/` is a deep module: a small interface over hidden implementation.
The network-facing packages are grouped as `endpoints/api` and `endpoints/restate`; each is a
separate package with the same entry-point rules. Process entrypoints live in `src/app/`,
with shared startup and shutdown code in `src/app/lib/server-runtime.ts`.

```
src/packages/<name>/
  index.ts   ← entry point (public); a package may have several root files
  lib/       ← implementation (private)
  tests/     ← tests + fixtures (private)
```

**Entry-point boundary.** Code outside a package imports only its root files, never anything in a subfolder. Prefer several small entry points over one barrel `index.ts` that re-exports a subtree.

**Intra-package freedom.** A package's own files import each other freely.

**Tests through entry points.** Files in `tests/` import package entry points and their own fixtures only, never internals.

**Evals through entry points.** `evals/` (optional) holds a package's promptfoo eval: `promptfooconfig.yaml`, `provider.ts` (calls the package's entry point), `tests.ts` (loads inputs from `data/`, see `src/lib/eval.ts`) and judge rubrics. Evals on synthetic inputs may instead commit them as `evals/cases/<case>/` (Markdown inputs plus a promptfoo `test.yaml`); never commit real resumes. Extraction evals may grade against a fixed answer key instead of judge-only rubrics: one `evals/jobs/<case>.md` per input, whose YAML header holds a `key:` list that `tests.ts` passes as `vars.key`, never as part of the input. Eval files run in Node under promptfoo: no `Bun.*`. Run with `bun run eval:<package>`; view results with `bun run eval:view`.

**No cycles.**

## Layers

`src/<app>/` (app) → `src/packages/*` → `src/lib/` (infra). Dependencies point down only: `src/lib` imports no packages or app code; packages import no app code.

Packages are also assigned to numbered dependency layers in `.dependency-cruiser.cjs` (`PACKAGE_LAYERS`), the only list of them.

Package imports point down only, with layer skipping allowed and no peer imports.
Package tests are exempt from layer restrictions.

Check: `bun run lint:boundaries` (part of `bun run check`).
