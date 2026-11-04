# Module ownership: profile, job-catalog, job-search

Status: accepted (2026-11-03)

## Context

Job processing and handjob mixed global jobs, resumes and a user's job list: stores queried each
other's tables, and matching added jobs to the job list as a side effect. A resume that became
ready was matched only by a later import.

## Decision

- Three backend modules:
  - `profile`: profiles and the complete resume lifecycle.
  - `job-catalog`: global jobs: fetching, saving and preparation (structured job, job
    classifiers).
  - `job-search`: the job list (triage, labels), imports and matching.
- Layers: endpoints → job-search → profile, job-catalog → libraries and `db`. Profile and
  job-catalog never import each other or job-search (`.dependency-cruiser.cjs`).
- Each module owns its tables in private `lib/tables.ts`, in its own Postgres schema (`profile`,
  `catalog`, `search`; `todos` stays in `public`). drizzle-kit reads `src/packages/*/lib/tables.ts`;
  `db` holds only the connection and migrations. Since `lib/` is private, only the owner touches
  its tables. Foreign keys across modules are dropped: modules keep each other's IDs only.
- Small or owner-held data is read synchronously through public services, e.g. job-search reads
  profile's ready resume versions and passes their IDs into its list queries.
- Facts cross modules as durable one-way Restate sends, wired in `endpoints/restate` so producers
  never depend on consumers: profile's `ResumeReady` (through `ResumeReadyListener`) goes to
  job-search's `ResumeReadyMatching`; job-catalog's `JobChanged` (through `JobChangedListener`)
  goes to `JobListSync.apply`.
- `JobChanged` carries a job's list facts and `revision`. Job-catalog sends it after every write
  step, including steps that skipped their write, reading the snapshot in its own journaled step
  (`read-job-snapshot`). `JobListSync.apply` upserts it into `search.jobs` unless the stored copy
  has the same or a higher revision (event-carried state transfer). Revisions order events from
  concurrent catalog writers and let later work detect matches made against stale job facts.
- The job list is server-side paged SQL over the `search` schema: keyset pages by newest or best
  match, counts, and match summaries stored with each match.
- No `JobPrepared` event: job-search awaits job-catalog's preparation steps itself.
- A job is saved to the job list (insert if absent; triage, trash and deletion kept) before any
  matching; match writes never touch the job list.
- Each resume–job pair is matched by `PairMatching`, an object keyed by the pair: invocations of a
  pair run one at a time. Automatic matching (import, `ResumeReady`) computes only absent results
  and sends without waiting, so one pair's failure never affects another. An explicit
  `recomputeMatch` replaces the pair's results and awaits `PairMatching.recompute`.
- Deleting a resume or a job takes no write guard; reads filter deleted resumes and jobs.
  Failures stay visible as a failed match or missing classifier results.
- `JobListSync` never fails for good: it retries without limit and pauses on persistent defects,
  so no event is dropped. `JobUrlPreparation.backfillJobChanges` re-sends every job's current
  `JobChanged` (README, Recovery).
- Recovery and backfill re-send `ResumeReady` through Restate ingress (README, Recovery):
  `ResumeReadyMatching` is ingress-reachable and first checks, in a journaled step, that the
  event names a ready, non-deleted resume version of that user, ignoring it otherwise.
- Restate service and handler names are kept, since Restate keys durable state by them.

## Consequences

- `search.jobs` is eventually consistent with the catalog: the job list may briefly show older job
  facts. Reads across modules are separate queries, not one snapshot.
- Changing step order or step shapes in existing handlers can break replay of in-flight
  invocations: drain them before deploying such changes.
- HTTP paths follow ownership (`/job-search/*`, `/job-catalog/*`), without aliases.
