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
bun src/cli.ts structured-candidate resume.md > candidate.json
bun src/cli.ts job-description-to-markdown <url> > job.md   # djinni.co or generic page
bun src/cli.ts structured-job job.md > job.json
bun src/cli.ts match-raw candidate.json job.json > match.json
```

View a match: `bun --cwd apps/viewer run dev`, open `http://localhost:3000/?path=/abs/path/match.json`.

Prepare numbered resume lines and a role timeline (not yet accepted by `match-raw`):

```bash
bun src/cli.ts candidate-resume resume.md 2026-10 > resume-timeline.json
```

The reference month bounds duration calculations. Months are inclusive; overlapping roles count
once in the total. Year-only ranges use approximate January–December bounds. Roles without a
stated end date or explicit current status are omitted rather than assigned invented dates.

## Development

`bun run check` (typecheck, lint, module boundaries) · `bun test` · evals: see [src/packages/README.md](src/packages/README.md).

## License

MIT
