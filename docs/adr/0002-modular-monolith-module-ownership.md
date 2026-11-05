# Module ownership: profile, postings, pipeline, job-list

Status: accepted (2026-11-03)

## Context

Job processing and matching mixed global jobs, resumes and a user's job list: stores queried each
other's tables, and matching added jobs to the job list as a side effect. A resume that became
ready was matched only by a later import.

## Decision

- Four backend modules, each owning its data and lifecycle:
  - `profile`: profiles, resumes and their text extraction.
  - `postings`: global job postings: crawling, normalizing and persisting them; publishes no events.
  - `pipeline`: imports, each job's structured job and job classifier results, each resume version's structured resume, and matches.
  - `job-list`: the user's job list (triage, labels) over its copies of postings, job classifiers and match list items.
- Layers: endpoints → job-list → pipeline → profile, postings → libraries and `db`.
  A module never imports a higher one; profile and postings never import each other
  (`backend/.dependency-cruiser.cjs`).
- Each module owns its tables in private `lib/tables.ts`, in its own Postgres schema (`profile`,
  `postings`, `pipeline`, `job_list`; `notes` stays in `public`). drizzle-kit reads
  `src/packages/*/lib/tables.ts`; `db` holds only the connection and migrations. No foreign keys
  cross modules: modules keep each other's IDs only.
- Small or owner-held data is read synchronously through public services, e.g. job-list reads
  profile's resume versions and pipeline's resume analyses; pipeline reads postings through `Postings.getJob`; job-list reads structured jobs and match details through `Pipeline`.
- Facts cross modules as durable one-way Restate sends. A producer declares an `<Event>Listener`
  service with an `<event>()` method; `endpoints/restate` wires it to the consumers' `on<Event>`
  handlers, so producers never depend on consumers:
  - `ResumeVersionAdded` → `ResumeAnalysis.onResumeVersionAdded`;
  - `JobImported` → `JobListSync.onJobImported`;
  - `JobAnalysisChanged` → `JobListSync.onJobAnalysisChanged`;
  - `MatchChanged` → `JobListSync.onMatchChanged`.
- An import gets the stored posting (`StoredPosting { jobId, revision, posting }`) from
  `JobFetching.findOrFetchJob`, records the import in `pipeline.import_log`, publishes
  `JobImported` (job-list copies the posting and adds the entry), then sends `JobAnalysis.analyze`
  (keyed by job).
- `ResumeVersionAdded` carries IDs only. `JobImported`, `JobAnalysisChanged` and `MatchChanged` carry state and a per-source `revision`
  (event-carried state transfer): after every write step, including one that skipped its write,
  the producer reads its persisted snapshot in its own journaled step and sends it: job classifier results, or a match's list facts. Revisions, of postings and analyses, order copies from
  concurrent writers, and let later work detect matches made against stale job facts.
- Analysis inputs stay fixed, so analyses and matches stay consistent with them: a stored job is
  never fetched again, a conflicting write keeps its stored Markdown, and analysis fills only absent
  results, never refreshing stored ones.
- `JobAnalysis`, an object keyed by job, computes only absent results through `JobAnalysisSteps`
  (one durable step per invocation). Declared model failures retry a bounded number of times, then
  stay visible as missing results; defects retry, then pause the invocation.
- `job_list.jobs` holds one copy row per job: posting columns guarded by `posting_revision`, job
  classifier columns by `analysis_revision`; `job_list.match_list_items` holds one row per match,
  guarded by its `revision`. Each upsert writes only its own columns, and only for a higher
  revision.
- An entry is added to the job list on `JobImported` (insert if absent; triage, trash and deletion
  kept). Pipeline scopes matching by its import log and never reads the job list. Matching starts
  from three triggers:
  - an import: once the job has its structured job, against the user's ready resumes;
  - storing the structured job: `MatchingTriggers.matchJob` handles one keyset page of importers
    per invocation and sends itself the next page;
  - analyzing a resume version: `ResumeAnalysis.onResumeVersionAdded` checks, in a journaled step,
    that the version is the profile's and has ready text (it is ingress-reachable for re-sends),
    structures it unless ready, then `MatchingTriggers.matchResumeVersion` matches the profile's
    imported, structured jobs.
- Each resume–job pair is serialized by `PairMatching`, keyed by the pair. Automatic matching
  computes only absent results and sends without waiting, so one pair's failure never affects
  another. A pair's `JobMatching` calls run one after another, not in parallel: a defect stops
  before the next call starts, so no write overlaps the pair's next invocation.
- The job list is server-side paged SQL over the `job_list` schema: keyset pages by newest or best
  match, counts, and match summaries stored with each match.
- Event consumers never fail for good: `JobListSync` and `JobAnalysis` retry without limit and
  pause on persistent defects. `JobAnalysisBackfill.analyzeMissing` sends `JobAnalysis.analyze` for
  every posting with an incomplete analysis; job-list copies are repaired by reviewed operator SQL,
  not event re-sends (README, Recovery).

## Consequences

- `job_list.jobs` is eventually consistent with postings and analyses: the job list may briefly
  show older facts. Reads across modules are separate queries, not one snapshot.
- Changing step order or step shapes, or removing a service, can break replay of in-flight
  invocations: drain them before deploying such changes.
- Restate object and workflow names are kept, since Restate keys durable state by them; plain
  services are renamed or removed only after draining.
- HTTP paths follow ownership (`/profile/*`, `/postings/*`, `/pipeline/*`, `/job-list/*`), without aliases.
