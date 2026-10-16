# resume-match

LLM pipeline that matches resumes to job descriptions: PDF/URL → Markdown → structured candidate profile and job criteria → per-criterion match with evidence.

## Setup

```bash
bun install
cp .env.example .env   # OpenAI-compatible gateway URL, key, models
```

## Usage

```bash
bun src/cli.ts pdf-to-markdown resume.pdf '{"country":"UA","employmentTypes":["FULL_TIME"],"locationTypes":["TELECOMMUTE"],"languages":{"en":"C1"}}' > resume.md
bun src/cli.ts candidate-resume resume.md 2026-10 > candidate.json
bun src/cli.ts job-description-to-markdown <url> > job.md   # djinni.co or generic page
bun src/cli.ts structured-job job.md > job.json
bun src/cli.ts match-raw candidate.json job.json > match.json
```

Job Markdown must include a nonempty string `id` in YAML frontmatter. The Djinni crawler
generates stable source-qualified IDs such as `djinni:853571`; extraction preserves them in
`metadata.id`, and matching carries them into `jobMetadata.id`. Add an ID to older files before
running `structured-job`.

Package APIs exchange `MarkdownWithMeta<M>` (`{ markdown, metadata }`), not YAML-bearing strings.
CLI and file adapters parse/serialize frontmatter; job and resume packages receive separate metadata.

View a match: `bun --cwd apps/viewer run dev`, open `http://localhost:3000/?path=/abs/path/match.json`.

Rate job description professionalism directly with Jev (`jev-latest` at
`https://api.typesafe.ai/v1/systemone` via `@ai-sdk/typesafe-ai`; requires
`TYPESAFE_AI_API_KEY` in `.env`):

```bash
bun src/cli.ts rate-job-professionalism job.md > professionalism.json
bun src/cli.ts score-job-professionalism job.md   # one overall Jev judgment, returns 0–1
```

Ignores the YAML header. Returns seven aspect scores, plus their
equal-weight mean; scores range from 0 to 1. Rubrics are based on
[job-ad quality research](docs/research/job-description-quality.md), not a validated scale.

Prepare numbered resume lines and a role timeline for `match-raw`:

```bash
bun src/cli.ts candidate-resume resume.md 2026-10 > resume-timeline.json
```

The reference month bounds duration calculations. Months are inclusive; overlapping roles count
once in the total. Year-only ranges use approximate January–December bounds. Roles without a
stated end date or explicit current status are omitted rather than assigned invented dates.

The older profile extraction command remains available separately:
`bun src/cli.ts structured-candidate resume.md > profile.json`.
Its output is not accepted by `match-raw`.

## Development

Generate a single-page public API reference: `bun run docs:api`, then open `.scratch/packages.html`.
It reads package-root exports and JSDoc, including re-exported definitions, without executing package code.
Top-of-file JSDoc marked `@packageDocumentation` appears as the package overview.
Basecoat styling and TypeScript syntax highlighting load from pinned CDN assets.
Package navigation and layer labels are generated from `.dependency-cruiser.cjs`.
Each package lists its direct package dependencies from dependency-cruiser, including type-only imports.

`bun run check` (typecheck, lint, module boundaries) · `bun test` · evals: see [src/packages/README.md](src/packages/README.md).

## License

MIT
