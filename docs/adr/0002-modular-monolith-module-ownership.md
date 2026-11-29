# Module ownership: profile, postings, pipeline, job-list

Status: accepted (2026-11-05)

## Context

Job fetching, analysis, matching and the user's job list were tangled: stores queried each other's
tables, matching added jobs to the job list, and the job list decided what got matched. The backend
is one deployable (a modular monolith) with Restate for durable background work.

## Decision

- Five domain modules, each owning its data and lifecycle, plus `endpoints`:
  - `profile`: profiles, resumes, resume versions and their text extraction (`ResumeProcessing`,
    keyed by resume version ID; an original version's ID is its resume's).
  - `postings`: global job postings, one per job ID: fetch via job-scraper, normalize, store
    (`JobFetching.findOrFetchJob`); reads index pages (`JobFetching.readIndexPage`) and identifies
    import pages (`Postings.identifyPage`). Publishes nothing.
  - `pipeline`: imports (`Imports`, persisted in `pipeline.imports` and `pipeline.import_pages`,
    one row per page visited) and the import log, job analysis
    (`JobAnalysis`, `JobAnalysisSteps`), resume analysis (`ResumeAnalysis`) and matching
    (`MatchingTriggers`, `PairMatching`, `JobMatching`). Knows nothing about job lists or triage:
    it reads which jobs its matching skips through its `JobExclusions` port.
  - `resume-export`: resume template filling (`TemplateFilling`, keyed by resume version ID), the
    stored filled templates and their rendering as HTML and PDF; reads versions through Profile.
  - `job-list`: what the user sees and curates: entries, triage, artifacts, labels, and the paged
    list over its own copies of postings, job classifiers and match list items.
  - `endpoints`: the HTTP API and the Restate endpoint; composes reads across modules (e.g. a
    resume's status from its text status and its resume analysis) and wires events to consumers.
- Layers (`backend/.dependency-cruiser.cjs`): endpoints → job-list → pipeline, resume-export →
  profile, postings → libraries and `db`. A module never imports a higher one or a peer. Events go
  up through listener ports wired in `endpoints/restate`; commands and reads go down. A lower
  module that must read a higher one's state declares a port the same way (`JobExclusions`).
- Each module owns its tables in private `lib/tables.ts`, in its own Postgres schema (`profile`,
  `postings`, `pipeline`, `job_list`, `resume_export`). No foreign keys cross modules and runtime
  code never reads another module's tables; modules keep each other's IDs and call public services.
- Events, as durable one-way Restate sends:
  - `ResumeVersionAdded` (profile, IDs only; published for every version, non-matchable versions
    included, and again when a non-matchable version becomes matchable) →
    `ResumeAnalysis.onResumeVersionAdded`.
  - `GlobalMatchingEnabled` (profile, version identity) →
    `MatchingTriggers.classifyResumeVersion` from the first page, without re-analysis.
  - `JobImported` (pipeline: profile, job, posting revision and posting facts) →
    `JobListSync.onJobImported`: copies the posting and adds the entry unless one exists, so a
    deleted entry stays deleted.
  - `JobAnalysisChanged` (job classifier results and the analysis revision) →
    `JobListSync.onJobAnalysisChanged`.
  - `MatchChanged` (a match's list facts and its revision) → `JobListSync.onMatchChanged`.

  Profile emits `ResumeVersionAdded` to start analysis without importing pipeline. The other three
  events carry state needed for SQL filtering, sorting and counting. Job-list independently guards
  posting columns with `posting_revision`, classifier columns with `analysis_revision`, and
  match-list items with their revision, accepting only newer state. Other data is read through
  public services.
- Pipeline drives itself from its own import log (`pipeline.import_log`): an import records it,
  publishes `JobImported` and sends `JobAnalysis.analyze`, which computes only job classifier
  results. Matching is split by cost: classifying is automatic, assessing is on demand.
  - Classifying: a pair's match classifiers run once the resume version's text and resume
    analysis are ready; the job needs only its Job Markdown. They start on an import (the user's
    analyzed resumes) and after a resume analysis (`MatchingTriggers.classifyResumeVersion`: the
    profile's imported jobs). `PairMatching.classifyMissing`, keyed by the pair, computes only
    absent results. The list shows and sorts by them.
  - Assessing: criterion assessments run only when the user requests them for one resume and job
    (`/pipeline/assessJobMatches` → `Pipeline.assessJobMatches`): every analyzed version of the
    resume in scope for the job gets `PairMatching.assessMissing`, which marks the match
    processing, has `JobAnalysis.structure` extract the structured job when absent (serialized
    per job, so concurrent requests extract it once), then assesses. A failed extraction or
    assessment marks the match failed; requesting again retries it. A match without a request has
    no assessment status (null).
  - The structured job is computed only on a job's first requested assessment, never on import.
- Resume analysis skips non-matchable versions. Every matching path requires a
  ready resume analysis, so this one check keeps them out of matching, job-list scores and counts.
  A non-matchable version's Markdown is edited in place (`ResumeMatching.updateResumeVersion`);
  making it matchable is one-way and publishes `ResumeVersionAdded` again. Resume-export stores
  each filled template with the SHA-256 of the Markdown it was filled from and fills again when
  the version's Markdown no longer has that hash. Matchable versions' text stays immutable.
- Matching skips a profile's jobs its job list excludes: deleted, trashed or archived entries; a
  job without an entry is included. Pipeline reads this live through its `JobExclusions` port,
  which endpoints wires to job-list's reads, inside the fanout steps, `classifyMissing`, before an
  assessment marks the match processing and before each classifier call; an assessment already
  started finishes. An assessment request for an excluded job is rejected (`JobNotAssessable`,
  checked by endpoints through job-list). Nothing is copied, so there is no drift or backfill.
  Restoring, unarchiving or setting a stage sends `MatchingTriggers.classifyJobs` (through
  `Pipeline.classifyJobs`, after the commit) for the touched jobs now included, on every such
  call, so a retried request re-sends; a failed send fails the request. It never starts
  assessments. Exclusion wins over a version scoped to the job. Job-list's matching counters
  (`pending`, `processing`, `unclassified`) count only included jobs; `processing` counts only
  requested assessments.
- Profile owns each version's matching scope: global or one job ID. Originals and existing versions
  are global; derived-version creation requires an explicit scope. A job ID need not be imported
  at creation, but matching always requires the profile's import log. All fanouts, assessment requests and each
  model step enforce scope and ownership. Job-list reads, scoring and counts use scopes read
  through Profile, without cross-module SQL. Pending counts are eligible listed pairs minus
  eligible stored matches, not the job/version Cartesian product.
- `Profile.enableGlobalMatching` durably promotes an owned, nondeleted version in `ResumeMatching`,
  then notifies a narrow Profile listener wired by endpoints. Promotion is one-way and idempotent;
  repeating its notification fills only missing matches. It keeps text, analysis and existing
  matches. Profile stores a nullable `target_job_id` without a cross-module foreign key; a check
  keeps original versions global.
- Analysis inputs stay fixed: a stored posting is never refetched, and analyses fill only absent
  results, never refreshing stored ones. Model steps run one per invocation (`JobAnalysisSteps`,
  `JobMatching`), re-check stored results inside the step, and retry a bounded number of times.
- Recovery has no event re-send backfills. Equal-revision events cannot repair corrupted copies.
  Recover projections through reviewed owner-table SQL, and missing computation through owner
  commands; see [Recovery](../../README.md#recovery).
- No backward compatibility: code serves only the current data and Restate shapes. Shape changes
  ship with reviewed data migrations, drained or cancelled invocations and cleared object state,
  not dual decoders or aliases.

## Consequences

- job-list's copies are eventually consistent with postings, analyses and matches; the list may
  briefly show older facts. Reads across modules are separate queries, not one snapshot.
- Deleting, trashing or archiving a job keeps its import but stops new matching work for it;
  deleted is final, even when the job is imported again. Archived jobs with a stage get no matches
  for new versions until unarchived.
- Changing step order or shapes, or removing a service, can break in-flight invocations: drain
  them before deploying, then re-register the deployment.
- Imports cost only job and match classifier calls; extraction and criterion assessment are paid
  per requested job. Until requested, a job shows no criterions and its matches no criterion
  counts; a failed extraction shows as a failed assessment, not a silently unmatched job.
- HTTP paths follow ownership (`/profile/*`, `/postings/*`, `/pipeline/*`, `/job-list/*`).
