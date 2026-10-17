# Match store has no freshness tracking

The match store builds a derived file (`candidate.json`, `job.json`, `match.json`) only when it is missing and never checks whether it is out of date: no timestamps, content fingerprints or build-parameter checks such as `asOf`. Rerunning reuses existing files; deleting a file, or rerunning from the viewer, rebuilds it. We accept outdated results to keep the store simple, since the freshness tracking we had was incomplete and still added complexity.
