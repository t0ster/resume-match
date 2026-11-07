# resume-match

LLM pipeline that matches resumes to jobs: PDF/URL → Markdown → structured resume and structured job → criterion assessments with evidence.

## Setup

```bash
bun install
cp backend/.env.example backend/.env   # OpenAI-compatible gateway URL, key, models
```

Indeed job pages are fetched with curl-impersonate (Bun `fetch` is blocked). Download
[lexiforest/curl-impersonate v2.3.2](https://github.com/lexiforest/curl-impersonate/releases/tag/v2.3.2)
(macOS: `curl-impersonate-v2.3.2.x86_64-macos.tar.gz`; elsewhere the matching platform asset), unpack it,
and set `CURL_IMPERSONATE_BIN` in `backend/.env` to the unpacked `curl-impersonate` binary path.
Optional: without it only Indeed fetches fail.

The Bun workspace contains `backend/` (pipeline and Restate services) and `frontend/`
(TanStack Start and shadcn/ui, preset `beXRTDCy`, pointer cursors enabled).
Dependencies belong to each workspace's `package.json`; install from root using the shared `bun.lock`.
Backend commands forward to `backend/`; `bun run check` verifies both workspaces.
Local data lives in `backend/data/`; shared scratch files live in root `.scratch/`.
Shared tooling lives in root `scripts/`.

Internal absolute imports use native `package.json#imports`: backend `#packages/*` and `#lib/*`;
frontend `#components/*`, `#pages/*`, `#lib/*`, and `#hooks/*`.
Cross-workspace imports use package exports, such as `@repo/backend/api/client`.

Start the frontend with `bun run frontend:dev` (`http://localhost:47381`);
build with `bun run frontend:build`.

Profile server functions live in `frontend/src/pages/dev-profile/api/profile.functions.ts`.
They use the workspace client `@repo/backend/api/client`,
hardcoded user ID `dev-user`, and server-only
`BACKEND_API_URL` (default `http://127.0.0.1:47382`; see `frontend/.env.example`).
Both are thin wrappers over the corresponding client methods: callers provide the API input
without `userId`, and receive the API result unchanged. Creation enforces a 10 MB decoded PDF
limit in its server-function validator and accepts `{ requestId, resumeId, title, source }`;
preferences are read with `getProfile` and partially updated with `updateProfile` (only the
changed fields are sent). Upload adaptation belongs
at the caller, not in these wrappers.

## Usage

Pipeline stages are packages under `backend/src/packages/`; call their entry points (see `bun run docs:api`):

- `resume-extraction`: resume PDF → Markdown.
- `job-scraper`: djinni.co job page URL → Markdown with Djinni job metadata; Djinni job list → job URLs.
- `structured-resume`: resume Markdown → numbered lines and stated roles (`StructuredResume.extract`); roles → timeline as of a month (`resolveTimeline`).
- `structured-job`: job Markdown → criterions with evidence quotes.
- `matching-core`: structured resume + structured job → criterion assessments (`MatchingCore.assessCriterions`).
- `postings`: global job postings: crawling by URL (via `job-scraper`), normalizing and persisting; a stored job is never refetched and keeps its stored Markdown, so its analysis and matches stay consistent; `listLatestJobs` for debugging.
- `pipeline`: URL imports, each resume version's structured resume, each posting's structured job and job classifier results (computed when a job is imported; only absent results are filled, stored ones are never refreshed), and each resume's matches.
- `classify`: Jev classifiers (job professionalism, CV relevance, seniority fit), 0–1 scores.
- `profile`: users' profiles (country, employment types, work arrangements, languages) and their resumes (title; one resume version with Markdown), whose text extraction it runs.
- `job-list`: the user's job list with shared triage and labels, over its copies of postings, job classifiers and match list items.
- `endpoints`: the HTTP API (`endpoints/api`) and the Restate endpoint (`endpoints/restate`); composes reads across modules and wires events to their consumers.
- `db`: PostgreSQL schema, migrations and connection (`bun run db:generate`, `bun run db:migrate`).

Job metadata requires a nonempty string `id`. The Djinni job source generates stable
source-qualified IDs such as `djinni:853571`.

Scraped documents use `MarkdownWithMeta<M>` (`{ markdown, metadata }`), not YAML-bearing strings:
`job-scraper` output and the legacy `structured-resume-v0` input. File adapters
(`backend/src/lib/markdown.ts`) parse frontmatter. `structured-job` and `structured-resume` take
Markdown strings; `matching-core` takes a structured resume and a structured job.

### Restate backend

`backend/src/packages/endpoints/restate/` serves the Restate services exported by the domain packages.
Start the shared Restate server via `devenv up restate` in
`~/Documents/Workspace/dev-infra`, then from this repository:

```bash
SERVE_RESTATE=true bun run serve                       # API + Restate, watch mode
restate deployments register --force http://127.0.0.1:9093  # Restate CLI, another terminal
```

`serve` loads `backend/.env`; `RESTATE_ENDPOINT_PORT` sets this project's service port.
`SERVE_RESTATE` accepts `true` or `false` (default); when enabled, both servers run in one
process on different ports. `bun run restate:serve` remains available for Restate only.
Register again after adding, removing or renaming Restate services or handlers; `--force` replaces
the existing registration of the same URL.
Clients call the services through `RESTATE_INGRESS_URL`, not the service endpoint.

Package boundaries and why matching runs as it does: [ADR 0002](docs/adr/0002-modular-monolith-module-ownership.md).

#### Recovery

Background work (job and resume analysis, matching, job-list copies) runs in Restate, which records each
step's result and each send, so work continues after a crash; it does not guarantee the work
succeeds. Ingress in dev: `http://127.0.0.1:8082` (`RESTATE_INGRESS_URL`). There are no event
re-send backfills.

Before any paid recovery, count the missing work read-only: missing structured jobs, job
classifier results and structured resumes, and the matching they start (one criterion assessment plus one call per match
classifier, for every affected user's ready resume and job). Each model step makes up to 3
attempts. Proceed only within the approved budget. `analyzeMissing`'s `limit` bounds jobs, not
model calls; its dry run counts missing job results only, not the matching they start.

| Situation | Action | Paid |
|---|---|---|
| Jobs with no structured job or a missing job classifier result | `analyzeMissing`: dry run a page, run the same page, then the next page with `afterJobId` = the run's `next` | Yes |
| A job missing from a user's job list, or its matches failed or incomplete | Re-import its URL through `/pipeline/importUrls` with a **new** `batchId` (a reused one is ignored); also retries the job's missing analysis. A job deleted from the trash stays deleted (its entry is a tombstone) | Yes |
| A resume version missing its analysis or matches | Re-send its `ResumeVersionAdded` to `ResumeAnalysis.onResumeVersionAdded`: it ignores a version that is not the profile's or has no ready text, computes only the missing analysis (retrying a failed one), then starts the missing matches | Yes |
| A resume whose extraction failed (e.g. a PDF without text) | Re-upload a corrected file; this creates a new resume, the failed one stays failed | Yes |
| An invocation paused (a handler kept failing on a bug) | Fix the cause, then `restate invocations list --status paused` and `restate invocations resume <id>` | As resumed |
| An invocation failed for good (handlers with `onDefect: "fail"`, e.g. matching) | Its result stays absent: use the analysis, re-import or resume row above | Yes |
| job-list's copies (`job_list.jobs`, `job_list.match_list_items`) are wrong or missing | Reviewed operator SQL from the owner's tables, writers stopped, owner revisions and triage kept | No |

```bash
# Job analyses: dry run, then the same page, then the next page
curl -X POST http://127.0.0.1:8082/JobAnalysisBackfill/analyzeMissing \
  -H 'content-type: application/json' -d '{"limit":20,"dryRun":true}'
curl -X POST http://127.0.0.1:8082/JobAnalysisBackfill/analyzeMissing \
  -H 'content-type: application/json' -d '{"limit":20}'

# Re-import (API)
curl -X POST http://127.0.0.1:47382/pipeline/importUrls \
  -H 'content-type: application/json' \
  -d '{"userId":"dev-user","batchId":"<new-uuid>","urls":["<url>"]}'

# Resume version missing analysis or matches (an original version's ID is its resume ID)
curl -X POST http://127.0.0.1:8082/ResumeAnalysis/<version-id>/onResumeVersionAdded/send \
  -H 'content-type: application/json' \
  -d '{"profileId":"<profile-id>","resumeId":"<resume-id>","resumeVersionId":"<version-id>"}'
```

Example SQL repair of job-list's job classifier copy (writers stopped first):

```sql
UPDATE job_list.jobs j
SET job_classifiers = a.classifier_results, analysis_revision = a.revision
FROM pipeline.job_analyses a
WHERE a.job_id = j.job_id;
```

Operator SQL may read several modules' schemas; runtime code never reads another module's tables.
Cutover when handlers' steps change: drain in-flight Restate invocations, deploy, re-register the
deployment (`restate deployments register`), then run an `analyzeMissing` dry run.

### Backend HTTP API

Run `bun run serve` for the API only. `API_PORT` defaults to `47382`; configuration loads from `backend/.env`.
This server-to-server API trusts the caller-supplied `userId`; it does not authenticate users.
POST JSON to service-owned operation paths:

- `/profile/getProfile`: `{ userId }` → `200 Profile`, or `null` before the user's profile is created (by a
  preference update, a resume, an import or a label).
- `/profile/updateProfile`: `{ userId, country?, employmentTypes?, locationTypes?, languages? }` → `200 Profile`; applies the given fields (at least one, else `400`), keeps the others, and creates the profile on first write.
- `/profile/createResume`: `{ requestId, userId, resumeId, title, source }` (`source`: `{ markdown }` or
  `{ pdfBase64 }`) → `200 { resumeId }`, or `409` for a taken resume ID. Creates a processing resume
  and returns while it is processed; retries reuse `requestId` as the Restate idempotency key.
- `/profile/getResume`: `{ userId, resumeId }` → `200 Resume` with title
  (`processing`, `ready` with content, or `failed` without content; composed from profile's text
  extraction and pipeline's resume analysis), or `404` when absent, deleted or owned by another user.
- `/profile/listResumes`: `{ userId }` → `200 ResumeSummary[]`, oldest first, without content.
- `/profile/deleteResume`: `{ userId, resumeId }` → `200 { resumeId }`, or `404`. Repeated deletion succeeds.
- `/profile/renameResume`: renames a resume.
- `/postings/listLatestJobs`: the 100 latest `StoredPosting { jobId, revision, posting }`, for debugging.
- `/job-list/listJobEntries`: `{ userId, folder, sort, resumeId?, query?, cursor?, limit, counts }` → `200 { items, next, total, counts }`: one keyset page of job list entries (triage, `matches` per resume).
- `/job-list/getMatch`: `{ userId, resumeId, jobId }` → `200 Match`, or `404`.
- `/job-list/getJobEntry`: `{ userId, jobId }` → `200` the job with the user's triage and matches, or `404`.
- `/pipeline/importUrls`: `{ userId, batchId, urls }` → `200 ImportBatch` (`{ batchId, createdAt, urls }`, each URL `pending`, `imported` with `jobId`, or `failed` with `error`); each job is added to the user's job list and, once analyzed, matched against the user's ready resumes in the background.
- `/pipeline/listImports`: the user's import batches, newest first; a batch is complete once no URL is pending.
- Triage and labels: `/job-list/{listLabels,createLabel,setJobLabel,setJobSeen,setJobStage,setJobStarred,setJobArchived,setJobTrashed,setJobNote,deleteJobs,emptyTrash}`.

A resume that becomes ready is matched against the profile's imported jobs automatically; no re-import is needed.

Services own input validation. HTTP maps invalid input to `400`, taken resume IDs to `409`,
and unexpected failures to `500` (Restate HTTP failures to `502`).

The side-effect-free client entrypoint is `backend/src/packages/endpoints/api/client.ts`, exported as
`@repo/backend/api/client`. It owns request paths, HTTP transport, response validation, and typed errors:

```ts
import { Effect } from "effect";
import { BackendApiClient } from "@repo/backend/api/client";

const resume = await Effect.runPromise(
  Effect.gen(function* () {
    const api = yield* BackendApiClient.Service;
    return yield* api.profile.getResume({ payload: { userId: "dev-user", resumeId: "resume-1" } });
  }).pipe(Effect.provide(BackendApiClient.layer({ baseUrl: "http://127.0.0.1:47382" }))),
);
```

Calls fail with the endpoint's declared domain errors (e.g. `ResumeNotFound`), plus transport and
decoding errors. Profile and structured resume contracts have side-effect-free `schema.ts` entrypoints;
the client imports no database, Restate, or LLM implementation.

Professionalism classifiers use Jev (`jev-latest` at `https://api.typesafe.ai/v1/systemone` via
`@ai-sdk/typesafe-ai`; requires `TYPESAFE_AI_API_KEY` in `backend/.env`). They ignore metadata and return
seven aspect scores plus their equal-weight mean, or one overall judgment; scores range from 0 to 1.
Rubrics are based on [job-ad quality research](docs/research/job-description-quality.md), not a
validated scale.

Structured resumes store roles as stated, so they do not go stale; matching resolves the timeline
with a caller-supplied reference month that bounds duration calculations. Months are
inclusive; overlapping roles count once in the total. Year-only ranges use approximate
January–December bounds. Roles without a stated end date or explicit current status are omitted
rather than assigned invented dates.

The older profile extraction (`structured-resume-v0`) remains available separately; its output
is not accepted by `matching-core`.

## Development

Generate a single-page public API reference: `bun run docs:api`, then open `.scratch/packages.html`.
It reads package-root exports and JSDoc, including re-exported definitions, without executing package code.
Top-of-file JSDoc marked `@packageDocumentation` appears as the package overview.
Basecoat styling and TypeScript syntax highlighting load from pinned CDN assets.
Package navigation and layer labels are generated from `backend/.dependency-cruiser.cjs`.
Each package lists its direct package dependencies from dependency-cruiser, including type-only imports.

`bun run check` (typecheck, lint, module boundaries) · `bun test --cwd backend` · evals: see [backend/src/packages/README.md](backend/src/packages/README.md).

## License

MIT
