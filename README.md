# resume-match

LLM pipeline that matches resumes to job descriptions: PDF/URL → Markdown → structured resume and job criteria → per-criterion match with evidence.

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
limit in its server-function validator and accepts `{ bucketId, resumeId, title, country?, employmentTypes?, locationTypes?, languages?, source }`;
lookup accepts `{ bucketId }`. Upload adaptation belongs at the caller, not in these wrappers.

## Usage

Pipeline stages are packages under `backend/src/packages/`; call their entry points (see `bun run docs:api`):

- `pdf-to-markdown`: resume PDF → Markdown.
- `job-scraper`: djinni.co job page URL → Markdown with Djinni job metadata; Djinni job list → job URLs.
- `job-sources`: job page URL → source-independent job and the source's metadata (`fetchJob`), converting each job source's document (`sourceDocumentToJob`); no database.
- `structured-resume`: resume Markdown → numbered lines and stated roles (`extractStructuredResume`); roles → timeline as of a month (`resolveTimeline`).
- `structured-job`: job Markdown → criterions with evidence quotes.
- `matching-core`: structured resume + job → per-criterion match (`matchResumeToJob`).
- `job-processing`: reads stored matches of users' resumes (`getMatch`) and the latest jobs (`listLatestJobs`, debugging only).
- `classify`: Jev classifiers (job professionalism, CV relevance, seniority fit), 0–1 scores.
- `usecase-v0`: imports resume and job files into a `match-store` and builds their matches.
- `profile`: users' resume buckets (title) and their resumes (Markdown, country, employment types, work arrangements, languages); see [ADR 0005](docs/adr/0005-resumes-own-their-facts-job-list-and-matches.md).
- `db`: PostgreSQL schema, migrations and connection (`bun run db:generate`, `bun run db:migrate`).

Job metadata requires a nonempty string `id`. The Djinni job source generates stable
source-qualified IDs such as `djinni:853571`; extraction preserves them in `metadata.id`, and
matching carries them into the match result.

Package APIs exchange `MarkdownWithMeta<M>` (`{ markdown, metadata }`), not YAML-bearing strings.
File adapters (`backend/src/lib/markdown.ts`) parse/serialize frontmatter; job and resume packages receive
separate metadata.

### Restate backend

`backend/src/packages/restate-endpoint/` serves the Restate services exported by the domain packages.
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

### Backend HTTP API

Run `bun run serve` for the API only. `API_PORT` defaults to `47382`; configuration loads from `backend/.env`.
This server-to-server API trusts the caller-supplied `userId`; it does not authenticate users.
POST JSON to service-owned operation paths:

- `/profile/createResumeBucket`: `{ userId, bucketId, resumeId, title, country?, employmentTypes?, locationTypes?, languages?, source }` →
  `202 { bucketId, resumeId }`. Creates the resume bucket with its original resume; calls Restate through
  its client SDK using `bucketId` as the idempotency key.
- `/profile/getResumeBucket`: `{ userId, bucketId }` → `200 ResumeBucket` with its original resume
  (`processing` or `ready`), or `404` when absent or owned by another user. Reads directly through `profile`.
- `/profile/listResumeBuckets`: `{ userId }` → `200 ResumeBucketSummary[]`, oldest first.
- `/profile/deleteResumeBucket`: `{ userId, bucketId }` → `200 { bucketId }`, or `404`.
- `/job-processing/getMatch`: `{ userId, resumeId, jobId }` → `200 Match`, or `404`.

Services own input validation. HTTP maps invalid input to `400`, taken bucket or resume IDs to `409`,
and Restate failures to `502`.

The side-effect-free client entrypoint is `backend/src/packages/api/client.ts`, exported as
`@repo/backend/api/client`. It owns request paths, HTTP transport, response validation, and typed errors:

```ts
import { createApiClient } from "@repo/backend/api/client";

const api = createApiClient({ baseUrl: "http://127.0.0.1:47382" });
const result = await api.profile.getResumeBucket({ userId: "dev-user", bucketId: "resume-1" });
```

Both profile methods return `{ status: "success", data }` or `{ status: "error", error }`.
Profile and structured resume contracts have side-effect-free `schema.ts` entrypoints;
the client imports no database, Restate, or LLM implementation.

Professionalism classifiers use Jev (`jev-latest` at `https://api.typesafe.ai/v1/systemone` via
`@ai-sdk/typesafe-ai`; requires `TYPESAFE_AI_API_KEY` in `backend/.env`). They ignore metadata and return
seven aspect scores plus their equal-weight mean, or one overall judgment; scores range from 0 to 1.
Rubrics are based on [job-ad quality research](docs/research/job-description-quality.md), not a
validated scale.

Structured resumes store roles as stated, so they do not go stale; matching resolves the timeline
with a reference month (the current month in use cases) that bounds duration calculations. Months are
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
