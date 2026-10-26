# Issue tracker: GitHub

Issues and specs live in GitHub Issues at `t0ster/resume-match`.
Use `gh`; pass `-R t0ster/resume-match` to repo-scoped commands.

Existing `.scratch/` tickets remain historical references; do not migrate
or delete them unless requested.

## Conventions

- Create: `gh issue create --title "..." --body "..."`.
  Use `--body-file -` with a heredoc for multiline bodies.
- Read: `gh issue view <number> --json number,title,body,labels,comments`.
- List: `gh issue list --state open --json number,title,body,labels`.
  Filter with `--label` and `--state` as needed.
- Comment: `gh issue comment <number> --body "..."`.
- Labels: `gh issue edit <number> --add-label "..."` or `--remove-label "..."`.
  Use the mappings in `triage-labels.md`.
- Close: `gh issue close <number> --comment "..."`.

## Pull requests as a triage surface

**PRs as a request surface: no.**

## Publish and fetch

To publish a spec or ticket, create a GitHub issue.
To fetch a ticket, read its referenced issue.

## Wayfinding operations

Used by `/wayfinder`:

- Map: one issue labelled `wayfinder:map`, with Notes / Decisions-so-far / Fog.
- Child: one issue per ticket, labelled `wayfinder:<type>`:
  `research`, `prototype`, `grilling`, or `task`.
- Link children as native sub-issues:
  `gh api --method POST repos/t0ster/resume-match/issues/<parent>/sub_issues -F sub_issue_id=<child-db-id>`.
  Get database IDs with
  `gh api repos/t0ster/resume-match/issues/<number> --jq .id`.
  If unavailable, use a task list in the map and `Part of #<map>` in each child.
- Blocking: use native dependencies:
  `gh api --method POST repos/t0ster/resume-match/issues/<child>/dependencies/blocked_by -F issue_id=<blocker-db-id>`.
  If unavailable, use `Blocked by: #<number>, #<number>` in the child body.
- Frontier: choose the first open child in map order with no open blockers
  and no assignee.
- Claim: `gh issue edit <number> --add-assignee @me` before working.
- Resolve: comment with the answer, close the child, then append a gist
  and issue link to the map's Decisions-so-far.
