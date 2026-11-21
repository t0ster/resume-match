# Resume scopes score the job list; they do not filter it

Status: accepted (2026-11-21)

Amends ADR 0001: resumes only score the shared job list.

## Context

A resume scope listed only the jobs its resume had a match for. Matching every global version
against every imported job is the main cost of the match classifiers, so stopping a version's
matching is the main saving, but it also emptied that resume's job list.

## Decision

- A resume scope lists every job in the folder, scored and sorted by that resume's matches;
  unscored jobs sort last by match.
- Matching of any version, the original included, can be stopped and resumed. The version
  becomes non-matchable; its stored matches are kept and still score the job list, but grow no
  further. Its text stays fixed: editing it would leave the matches describing other text, so
  changes go into a new version. Only versions created export-only are edited in place.
- A resume's count is the jobs it scores.

## Consequences

- Choosing a resume no longer narrows the list; folder counts are the same in every scope.
- A stopped version's scores cover only the jobs matched before it stopped.
