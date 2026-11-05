# Notes

`/notes` is the reference for list/detail screens on Effect Atom; new screens copy it. A bounded,
filtered list of note summaries on the left and the selected note's editor on the right, with
optimistic mutations. Backend: `backend/src/packages/notes`.

Imports only point down: `page.tsx` and `ui/` → `atoms.ts` → `lib/`, `atoms.ts` → `api/`; never upward.
Routes (`routes/notes.tsx`) configure loading and render the page.

## Built-in vs custom

- **Built-in:** `Atom.family` + per-note `Atom.optimistic` / `Atom.optimisticFn` give concurrent
  transitions with independent rollback. `Atom.fn` / `AsyncResult` track pending state;
  `Atom.Reset` interrupts reads and aborts fetch. `Atom.serializable` + `skipInitialRun` and the
  vendored router integration hydrate SSR (the first page and the selected note's detail).
  `@tanstack/react-virtual` virtualizes rows.
- **Window:** custom; `Atom.pull` only accumulates forward. Whole-feed optimism would wait for
  every transition before rolling back and refresh the whole source on success.
- **Cache:** one entry per note holds its summary and, once read, its full note, each at its
  highest version; a newer summary drops an older full note, which the editor rereads. Only
  confirmed deletions tombstone; a not-found read is not a deletion. Each confirmed change bumps
  the note's generation; a detail read started before it is ignored. Read entries are pruned on
  eviction; own confirmations, pending and failed notes and the selected note stay. Responses
  update the cache; mutations never refetch.
- **Membership (`place`, `pageFor`):** own confirmations and pending changes insert notes by seq
  (gaps belong to the server page above; above the top only while `atTop`, below the bottom only
  while `atBottom`) or remove them. Created pages cover only their own IDs. Placement reruns after
  every read.
- **Detail:** the editor reads the cache; `getNote` runs only when it lacks a full note at the
  summary's version. The route loader awaits it only during SSR; in the browser the editor shows
  the cached summary with skeletons while it loads.
- **Settling:** pass the merged cache value to the optimistic setter; the transition's closing
  refresh of its derived source reports no change once the cache holds the result.
- **Cancellation:** Start exposes no handler signal; reads pass `getRequest().signal` through
  `callBackend`. Mutations are not cancelled.

## Known limits

- While a note's own change saves, its tag toggles, Save and Delete are blocked at once (one
  change per note; other notes stay usable); title and body stay editable, and an edited draft
  is kept. Blocked controls look disabled, like the shared Loading badge for all notes reads and
  changes, only after 300 ms, so fast saves change nothing visibly. Blocking does not order
  writes after an ambiguous network failure: a request that failed in the browser may still
  commit on the server. Last write wins; there is no conflict detection.
- Unsaved title/body edits are discarded when the selection changes; a reread of the selected
  note keeps them.
- A note is read-only until its creation is confirmed; a failed creation offers Retry (the exact
  original payload) or Dismiss.
- Paging is live: others' changes can cause skips or late appearances, never duplicates. Notes
  keep cached values until read again. No cross-tab/live sync; switching filters rereads the first page.
- Own changed notes, tombstones and failures accumulate for the session; only read notes are bounded.
- If creations evict every server page, no older cursor remains until the first page is reread.
- Own tag changes into a filter can grow a page past 50 rows. One page can exceed 500 while a slow
  refresh reconciles confirmations made meanwhile, since eviction keeps one page.
- If this client deleted every note of an in-flight refresh and older notes remain, a creation
  confirmed meanwhile stays hidden until paging or refresh.
- `vite preview` compression hides client disconnects from Start's signal; verify cancellation
  on the dev or production server.
