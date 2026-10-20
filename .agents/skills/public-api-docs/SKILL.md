---
name: public-api-docs
description: Generate or update this project's single-page public API reference. Use when refreshing package documentation, adding package overviews, or changing the generated API page's content or presentation.
---

# Public API docs

Run commands from `backend/` under the repository root (three directories above this skill
directory). Paths below are relative to `backend/`. Root `bun run` scripts also forward there.

## Generate

1. Run `bun run docs:api`.
2. Confirm generation succeeds and reports package/symbol counts. Default output: `.scratch/packages.html`.
3. Report the output path. Open it in a browser when requested.

For a different output path, run:

```sh
bun scripts/generate-api-docs.ts /absolute/path/api.html
```

## Update

Edit the source that owns the requested change, then regenerate:

- **API descriptions:** JSDoc attached to exported declarations.
- **Package overviews:** first JSDoc comment in a package-root entry point, explicitly marked `@packageDocumentation`.
- **Extraction, layout, or styling:** `scripts/generate-api-docs.ts`.
- **Package layers:** `.dependency-cruiser.cjs`, the sole source of truth.
- **Dependencies:** actual package imports; the generator reads dependency-cruiser's graph, including type-only imports.

Keep private implementation details private. Document re-exported declarations at their definition.
Generated `.scratch/packages.html` is disposable output, not an editing surface.

Preserve the lightweight design: one HTML page, Basecoat and highlight.js through pinned CDN assets,
system light/dark mode, and no documentation framework or required server.

## Verify changes

1. Run `bun run docs:api` and `bun run check`.
2. If the generator changed, also run `bunx oxlint scripts/generate-api-docs.ts`.
3. Inspect the generated page in a browser for content or presentation changes:
   - Requested text appears in the correct package or symbol.
   - Layer grouping and dependency links match the cruiser configuration and graph.
   - Code highlighting loads; both system themes work when styling changes.
4. Report the output path and verification results. Commit only when requested.
