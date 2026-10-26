# Todos

`/todos` is an isolated Effect 4 demo. Existing pages continue using TanStack Query.

- `todos-contract.ts`: schemas and RPC operations, including typed `TodoNotFound`.
- `todos-service.ts`: Effect service with one in-memory `Ref`; creation request IDs deduplicate retries, deletes are idempotent.
- `todos-server.ts`: server-only runtime and HTTP RPC handler at `/api/todos/rpc`.
- `todos-client.ts`: generated RPC client in the browser; the same service directly during SSR.
- `todos-atoms.ts`: confirmed data plus pending operation overlays. Each completion changes only its own row; failures remove only their own overlay. A saving row cannot be edited again, but different rows save concurrently. Retried adds temporarily exclude row edits: their unknown server ID may alias an already-visible row.
- `todos-page.tsx`: shadcn controls and retryable errors.

The router creates one registry per SSR request. Carlo's [vendored integration](../../vendor/effect-atom-tanstack-react-router/README.md) hydrates the serializable read atom with `skipInitialRun`, avoiding a duplicate browser fetch. Request cleanup disposes the registry, not the server store. Mutations reconcile returned entities; Refresh explicitly reloads the list.

Storage is shared across visitors and lost on process restart or server-module hot reload. There is no authentication or cross-tab push. Creation receipts last for the process lifetime. This is not a production storage or privacy model.

## Verify

Run `bun run typecheck`, `bun run lint`, `bun run check`, and `bun run build` from `frontend/`.

In a browser:

1. Open `/todos` directly: server HTML contains the seeded list; hydration sends no list RPC.
2. Add, complete/reopen, and delete: changes appear before the RPC response.
3. Hold two requests and complete them in reverse order; fail one. Only its change rolls back, and pending indicators clear.
4. Retry failed operations. Drop an add/delete response *after* the server commits, then retry: no duplicate creation or stuck deleted row.
5. Refresh or open another browser context: confirmed state is shared. Restart the server: seeds return.
6. Navigate away during a mutation and back: the operation still settles. Existing Query-backed pages still work.
