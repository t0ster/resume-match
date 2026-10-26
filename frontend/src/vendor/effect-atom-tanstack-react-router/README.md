# Effect Atom / TanStack Router integration

Vendored from `effect-atom-tanstack-react-router` **0.2.0**, MIT licensed.
Copyright and permission notice are preserved in [LICENSE](LICENSE).

- Repository: https://github.com/carloitaben/effect-atom-tanstack-router
- Release commit: `2bfe73056f5bad657a190e85e5cc1dbfc421c614`
- Source: `packages/effect-atom-tanstack-react-router/src/index.ts`
- Original source SHA-256: `5d7c1e68bbffefce7bec93837bf66fb719efa7f8ab59c0a22c50646dfec7d980`
- Published `dist/index.mjs` SHA-256: `39f8ca6d1e74aada9f6858051ef8dac06598657b919848b11bead8c226b6bf0d`

Local changes: file renamed to `router-atom-integration.ts` and formatted with
the frontend's Prettier configuration. The stream pump derives its input type
from `reader.read` to accommodate this workspace's DOM/Bun stream declarations.
No behavioral changes.
Scoped ESLint overrides preserve upstream naming, shadowing, and environment guards;
type checking and all other lint rules still apply.

`@tanstack/router-core` is now a direct dependency, pinned to the version already
used by our router, because this source imports its `isServer` entry point.

When updating, compare against this commit, preserve the license, and verify SSR
hydration, no duplicate initial read, Query integration coexistence, and request
cleanup. Our router owns registry disposal; todo read atoms use `skipInitialRun`.
