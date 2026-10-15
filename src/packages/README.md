# Packages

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

**No cycles.**

## Layers

`src/*.ts` (app, e.g. `cli.ts`) → `src/packages/*` → `src/lib/` (infra). Dependencies point down only: `src/lib` imports no packages or app code; packages import no app code.

Packages share one layer, so by default a package may not import another package. To make one package depend on others, list it in `PACKAGE_DEPENDENCIES` in `.dependency-cruiser.cjs` (e.g. `matching: ["candidate-profile"]`). Package tests may import any package's entry points.

Check: `bun run lint:boundaries` (part of `bun run check`).
