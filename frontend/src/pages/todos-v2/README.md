# Todos v2

`/todos-v2` is the reference for bounded, filtered feeds with optimistic mutations on Effect
Atom; new screens copy it. Backend: `backend/src/packages/todos`.

Imports only point down: `page.tsx` and `ui/` → `atoms.ts` → `lib/`, `atoms.ts` → `api/`; never upward.

## Built-in vs custom

- **Built-in:** `Atom.family` + per-row `Atom.optimistic` / `Atom.optimisticFn` give concurrent
  transitions with independent rollback. `Atom.fn` / `AsyncResult` track pending state;
  `Atom.Reset` interrupts reads and aborts fetch. `Atom.serializable` + `skipInitialRun` and the
  vendored router integration hydrate SSR. `@tanstack/react-virtual` virtualizes rows.
- **Window:** custom; `Atom.pull` only accumulates forward. Whole-feed optimism would wait for
  every transition before rolling back and refresh the whole source on success.
- **Cache:** higher versions win; delete tombstones always win. Read rows are pruned on
  eviction; own confirmed changes stay for the session, so stale reads cannot undo them.
  Responses update the cache; mutations never refetch.
- **Membership (`place`, `pageFor`):** own confirmations insert rows by seq (gaps belong to the
  server page above; above the top only while `atTop`, below the bottom only while `atBottom`)
  or remove them. Created pages cover only their own IDs. Placement reruns after every read.
- **Settling:** pass the merged cache value to the optimistic setter; the transition's closing
  refresh of its derived source reports no change once the cache holds the result.
- **Cancellation:** Start exposes no handler signal; reads pass `getRequest().signal` through
  `callBackend`. Mutations are not cancelled.

## Known limits

- A row's controls are disabled while its own change saves; other rows stay usable. A second
  change on the same row is not possible until the first settles. Disabling does not order writes
  after an ambiguous network failure: a request that failed in the browser may still commit on the
  server.
- Paging is live: others' changes can cause skips or late appearances, never duplicates. Rows
  keep cached values until read again. No cross-tab/live sync; refresh rereads the first page.
- Own changed rows and tombstones accumulate for the session; only read rows are bounded.
- If creations evict every server page, no older cursor remains until refresh.
- Own toggles into a filter can grow a page past 50 rows. One page can exceed 500 while a slow
  refresh reconciles confirmations made meanwhile, since eviction keeps one page.
- If this client deleted every row of an in-flight refresh and older rows remain, a creation
  confirmed meanwhile stays hidden until paging or refresh.
- `vite preview` compression hides client disconnects from Start's signal; verify cancellation
  on the dev or production server.
