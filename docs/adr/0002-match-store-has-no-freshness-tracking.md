# Match store has no freshness tracking

Status: accepted; revised 2026-10-20

The match store never checks whether a derived file is out of date: no timestamps, content fingerprints or build-parameter checks such as `asOf`.

- `candidate.json` and `job.json` are built once, when missing. Delete one to rebuild it. Rebuilding `job.json` regenerates its criterion ids, so delete the job's `match.json` files with it.
- `match.json` and classifier results are overwritten each time their action runs. Callers decide whether to run it; the use cases do not skip existing results.

We accept outdated results to keep the store simple, since the freshness tracking we had was incomplete and still added complexity.

## Revision

Previously every derived file was built only when missing, and the viewer's rerun re-extracted `job.json`. That gave the job new criterion ids and broke other candidates' matches for the job, and it needed a second match use case (`rematchJob`). Matching now always overwrites `match.json` and never re-extracts the job.
