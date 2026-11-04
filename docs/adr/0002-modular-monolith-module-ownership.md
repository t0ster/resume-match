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
  `catalog`, `search`), without foreign keys across modules. Job-search keeps a copy of catalog
  job list facts (`search.jobs`), updated from job-catalog's `JobChanged` through
  `JobChangedListener` and kept at the highest `revision`.
- Job-search reads profile and job-catalog through their synchronous public services. Profile
  sends one durable notification, `ResumeReady`, after a resume is ready, through
  `ResumeReadyListener`; `endpoints/restate` wires it to job-search's `ResumeReadyMatching`, so
  profile does not depend on job-search.
- No `JobPrepared` event: job-search awaits job-catalog's preparation steps itself.
- A job is saved to the job list (insert if absent; triage, trash and deletion kept) before any
  matching; match writes never touch the job list.
- Each resume–job pair is matched by `PairMatching`, an object keyed by the pair: invocations of a
  pair run one at a time. Automatic matching (import, `ResumeReady`) computes only absent results
  and sends without waiting, so one pair's failure never affects another. An explicit
  `recomputeMatch` replaces the pair's results and awaits `PairMatching.recompute`.
- Deleting a resume or a job takes no write guard; reads filter deleted resumes and jobs.
  Failures stay visible as a failed match or missing classifier results.
- Recovery and backfill re-send `ResumeReady` through Restate ingress (README, Recovery):
  `ResumeReadyMatching` is ingress-reachable and first checks, in a journaled step, that the
  event names a ready, non-deleted resume version of that user, ignoring it otherwise.
- Restate service and handler names are kept, since Restate keys durable state by them.

## Consequences

- Reads across modules are separate queries, not one snapshot; job-search reads its own rows
  first, then profile, then job-catalog.
- Changing step order in existing handlers can break replay of in-flight invocations.
- HTTP paths follow ownership (`/job-search/*`, `/job-catalog/*`), without aliases.
