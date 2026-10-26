# Todos

`/todos` is an isolated Effect 4 demo. Existing pages continue using TanStack Query.

- `todos-contract.ts`: schemas and RPC operations, including typed not-found, existing-ID, and idempotency-conflict errors.
- `todo-store.ts`: `TodoStore` Effect service; soft-deleted rows and mutation receipts commit atomically in one in-memory `Ref`.
- `todos-server.ts`: server-only runtime and HTTP RPC handler at `/api/todos/rpc`.
- `todos-client.ts`: generated RPC client in the browser; the same service directly during SSR.
- `todos-atoms.ts`: confirmed data plus pending operation overlays. Each completion changes only its own row; failures remove only their own overlay. A saving row cannot be edited again, but different rows save concurrently, including during creation retries.
- `todos-page.tsx`: shadcn controls and retryable errors.

The router creates one registry per SSR request. Carlo's [vendored integration](../../vendor/effect-atom-tanstack-react-router/README.md) hydrates the serializable read atom with `skipInitialRun`, avoiding a duplicate browser fetch. Request cleanup disposes the registry, not the server store. After each successful mutation, the client reads the list and reconciles only the affected row: a replayed result describes the original execution, not current state. Refresh explicitly reloads the whole list.

## Mutation contract

```ts
store.create({ id, title }, { idempotencyKey })
store.setCompleted({ id, completed }, { idempotencyKey })
store.delete({ id }, { idempotencyKey })
```

The browser generates a permanent todo ID before creation and a separate idempotency key for each mutation. A retry preserves both input and key. RPC payloads carry `{ input, options: { idempotencyKey } }`; the same adapter serves HTTP and SSR.

Every key identifies one operation and its input across the entire store. Repeating it returns the original success or domain error without applying the mutation again. Reusing it with another operation or different input fails with `IdempotencyConflict`. A failed not-found operation stays failed under that key even if the entity is created later.

Delete marks an existing row deleted and returns `void`; repeated deletes, including those with new keys or missing IDs, succeed. Lists omit deleted rows, updates cannot target them, and creation cannot reuse their IDs. Creation with an already-reserved ID and a new key fails with `TodoAlreadyExists`. Retrying an old successful creation after deletion still returns its original todo, but does not revive it; the client's follow-up read keeps it out of the UI.

Storage is shared across visitors and lost on process restart or server-module hot reload. There is no authentication, cross-tab push, or version check against another visitor's edits. Mutation receipts and soft-deleted rows last for the process lifetime without eviction. This is not a production storage or privacy model.

## Verify

Run `bun run typecheck`, `bun run lint`, `bun run check`, and `bun run build` from `frontend/`.

In a browser:

1. Open `/todos` directly: server HTML contains the seeded list; hydration sends no list RPC.
2. Add, complete/reopen, and delete: changes appear before the RPC response.
3. Hold two requests and complete them in reverse order; fail one. Only its change rolls back, and pending indicators clear.
4. Retry failed operations. Drop any mutation response *after* the server commits, then retry: same key and result, no duplicate execution. Complete/reopen between update attempts: retry must not undo the newer change.
5. Refresh or open another browser context: confirmed state is shared. Restart the server: seeds return.
6. Navigate away during a mutation and back: the operation still settles. Existing Query-backed pages still work.
7. Delete a created todo, then replay its creation and delete with their original keys: responses match the originals, but the list stays empty for that ID. A new creation key cannot reuse the deleted ID.
8. Reuse a key with another operation or changed input: expect `IdempotencyConflict`. Hold mutations on different rows and fail one follow-up list read: only that operation rolls back; its retry reconciles current state.
