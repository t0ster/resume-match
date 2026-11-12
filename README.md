# resume-match

Matches resumes to jobs with LLMs: PDF/URL → Markdown → structured resume and job → criterion assessments with evidence.

## Setup

```bash
bun install
cp backend/.env.example backend/.env   # gateway URL, keys, models
```

Optional: for Indeed pages, set `CURL_IMPERSONATE_BIN` to a
[curl-impersonate v2.3.2](https://github.com/lexiforest/curl-impersonate/releases/tag/v2.3.2) binary.

## Run

```bash
cd ~/Documents/Workspace/dev-infra && devenv up restate   # shared Restate server
SERVE_RESTATE=true bun run serve                          # API :47382 + Restate endpoint :9093
restate deployments register http://127.0.0.1:9093        # once per new endpoint URL
bun run frontend:dev                                      # http://localhost:47381
```

Changed Restate services or handlers need a new endpoint URL; Restate rejects re-registering
the same URL (`META0004`). Keep the old endpoint up for in-flight work; never `--force` while work is in flight.

### Recovery

Restate resumes work after crashes. Before paid recovery, count missing work read-only.
Missing job analyses: `JobAnalysisBackfill/analyzeMissing` (dry run first). Missing job or
matches: re-import with a new `importId`. Stuck import: `/pipeline/stopImport`, then
`/pipeline/retryImport`, then kill or resume its leftover paused visits (`restate invocations
kill|resume <id>`): they settle nothing. Paused invocations: fix, then `restate invocations resume <id>`.

## Check

`bun run check` · `bun test --cwd backend` · `bun run docs:api` (package reference) ·
evals: [backend/src/packages/README.md](backend/src/packages/README.md)

## License

MIT
