# resume-match

LLM pipeline that matches resumes to jobs: PDF/URL → Markdown → structured resume and structured job → criterion assessments with evidence.

## Setup

```bash
bun install
cp backend/.env.example backend/.env   # OpenAI-compatible gateway URL, key, models
```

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
preferences are read and replaced with `getProfile` / `updateProfile`. Upload adaptation belongs
at the caller, not in these wrappers.

## Usage

Pipeline stages are packages under `backend/src/packages/`; call their entry points (see `bun run docs:api`):

- `pdf-to-markdown`: resume PDF → Markdown.
- `job-scraper`: djinni.co job page URL → Markdown with Djinni job metadata; Djinni job list → job URLs.
- `structured-resume`: resume Markdown → numbered lines and stated roles (`StructuredResume.extract`); roles → timeline as of a month (`resolveTimeline`).
- `structured-job`: job Markdown → criterions with evidence quotes.
- `matching-core`: structured resume + structured job → criterion assessments (`MatchingCore.assessCriterions`).
- `postings`: global job postings: crawling by URL (via `job-scraper`), normalizing and persisting; a stored job is never refetched and keeps its stored Markdown, so its analysis and matches stay consistent; `listLatestJobs` for debugging.
- `job-analysis`: each posting's structured job and job classifier results, computed when a job is imported; only absent results are filled, stored ones are never refreshed.
- `classify`: Jev classifiers (job professionalism, CV relevance, seniority fit), 0–1 scores.
- `profile`: users' profiles (country, employment types, work arrangements, languages) and their resumes (title; one resume version with Markdown).
- `job-search`: the user's job list with shared triage and labels, URL imports, and each resume's matches.
- `db`: PostgreSQL schema, migrations and connection (`bun run db:generate`, `bun run db:migrate`).

Job metadata requires a nonempty string `id`. The Djinni job source generates stable
source-qualified IDs such as `djinni:853571`.

Package APIs exchange `MarkdownWithMeta<M>` (`{ markdown, metadata }`), not YAML-bearing strings.
File adapters (`backend/src/lib/markdown.ts`) parse frontmatter; job and resume packages receive
separate metadata.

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

Matching for a ready resume never ran or stopped: re-send its `ResumeReady` through ingress
(`RESTATE_INGRESS_URL`, `http://127.0.0.1:8082` in dev). This is also the backfill for resumes
that were ready before automatic matching existed. An original version's ID is its resume ID:

```bash
curl -X POST http://127.0.0.1:8082/MatchingTriggers/onResumeReady/send \
  -H 'content-type: application/json' \
  -d '{"userId":"dev-user","resumeId":"<resume-id>","resumeVersionId":"<resume-id>"}'
```

The handler ignores an event that does not name a ready, non-deleted resume of that user.
Re-sending is safe: matching computes only absent results, one pair at a time.

A posting's analysis is incomplete (no structured job or a missing job classifier result): start
`JobAnalysis.analyze` for such postings with `analyzeMissing`. It makes paid model calls, so run a
dry run first and compare `jobs`, `missingStructured` and `missingClassifierResults` with the
budget, counting matching too: a job that becomes structured is matched against the ready resumes of
every user who saved it (assessments plus each match classifier per pair). Then run the same `limit` and
`afterJobId` for real; only after that, pass its `next` (null at the end) as the next page's
`afterJobId`. `limit` (1–500) bounds the sends. Only absent results are computed, but a failed analysis stays
absent, so a re-run pays for it again. Dispatch is asynchronous: `jobs` counts sends, not finished
analyses.

```bash
# 1. preview a page; 2. run the same page; 3. repeat with afterJobId = the run's next
curl -X POST http://127.0.0.1:8082/JobAnalysisBackfill/analyzeMissing \
  -H 'content-type: application/json' -d '{"limit":20,"dryRun":true}'
curl -X POST http://127.0.0.1:8082/JobAnalysisBackfill/analyzeMissing \
  -H 'content-type: application/json' -d '{"limit":20}'
```

The job list's copy of analyses (`search.jobs`) is stale: re-send every analysis's
`JobAnalysisChanged` (structured job and job classifiers); older revisions are ignored. It makes
no analysis calls, but an event for a structured job not yet matched starts its matching fan-out
(paid), so check pending matches first. Posting facts are copied by imports.

```bash
curl -X POST http://127.0.0.1:8082/JobAnalysisBackfill/backfillJobAnalysisChanges/send
```

Cutover when handlers' steps change: drain in-flight Restate invocations, deploy, re-register the
deployment (`restate deployments register`), then run `backfillJobAnalysisChanges` and an
`analyzeMissing` dry run above.

Paused invocations, with the Restate CLI (admin API at `RESTATE_ADMIN_URL`, `http://127.0.0.1:9070`):

```bash
restate invocations list --status paused       # paused invocations, with IDs
restate invocations resume <invocation-id>     # resume one after fixing the cause
```

### Backend HTTP API

Run `bun run serve` for the API only. `API_PORT` defaults to `47382`; configuration loads from `backend/.env`.
This server-to-server API trusts the caller-supplied `userId`; it does not authenticate users.
POST JSON to service-owned operation paths:

- `/profile/getProfile`: `{ userId }` → `200 Profile`; an empty profile for unknown users.
- `/profile/updateProfile`: `{ userId, country, employmentTypes, locationTypes, languages }` → `200 Profile`; replaces the profile.
- `/profile/createResume`: `{ requestId, userId, resumeId, title, source }` (`source`: `{ markdown }` or
  `{ pdfBase64 }`) → `200 { resumeId }`, or `409` for a taken resume ID. Creates a processing resume
  and returns while it is processed; retries reuse `requestId` as the Restate idempotency key.
- `/profile/getResume`: `{ userId, resumeId }` → `200 Resume` with title
  (`processing`, `ready` with content, or `failed` without content), or `404` when absent, deleted
  or owned by another user.
- `/profile/listResumes`: `{ userId }` → `200 ResumeSummary[]`, oldest first, without content.
- `/profile/deleteResume`: `{ userId, resumeId }` → `200 { resumeId }`, or `404`. Repeated deletion succeeds.
- `/profile/renameResume`: renames a resume.
- `/postings/listLatestJobs`: the 100 latest `StoredPosting { jobId, revision, posting }`, for debugging.
- `/job-search/listJobEntries`: `{ userId, folder, sort, resumeId?, query?, cursor?, limit, counts }` → `200 { items, next, total, counts }`: one keyset page of job list entries (triage, `matches` per resume).
- `/job-search/getMatch`: `{ userId, resumeId, jobId }` → `200 Match`, or `404`.
- `/job-search/importUrls`: `{ userId, batchId, urls }` → `200 { batchId }`; each job is saved to the job list and, once analyzed, matched against the user's ready resumes in the background.
- `/job-search/listImports`: the user's import batches.
- Triage and labels: `/job-search/{listLabels,createLabel,setJobLabel,setJobSeen,setJobStage,setJobStarred,setJobArchived,setJobTrashed,setJobNote,deleteJobs,emptyTrash,getJob}`.

A resume that becomes ready is matched against the user's job list automatically; no re-import is needed.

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
