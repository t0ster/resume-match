# Issue tracker: Local Markdown

Issues and specs live as markdown files in `backend/.scratch/` (repository-relative).
Paths below are relative to `backend/`.

## Conventions

- Feature directory: `.scratch/<feature-slug>/`.
- Spec: `spec.md` inside that directory.
- Tickets: `issues/<NN>-<slug>.md`, numbered from `01`; one file per ticket.
- Triage state: `Status:` near the top, using `triage-labels.md`.
- Conversation: append under `## Comments`.

## Publish and fetch

To publish, create the spec or individual ticket files using these paths.
To fetch, read the referenced ticket file.

## Wayfinding operations

Used by `/wayfinder`:

- Map: `.scratch/<effort>/map.md`, with Notes / Decisions-so-far / Fog.
- Child: `.scratch/<effort>/issues/NN-<slug>.md`, with the question in the body.
- Type: `Type: research`, `prototype`, `grilling`, or `task`.
- Lifecycle: open → claimed → resolved, recorded in `Status:`.
  These lifecycle values apply to wayfinding tickets, not triage roles.
- Blocking: `Blocked by: NN, NN`; unblocked when all listed tickets are resolved.
- Frontier: choose the lowest-numbered open, unblocked, unclaimed ticket.
- Claim: save `Status: claimed` before working.
- Resolve: append `## Answer`, save `Status: resolved`, then append
  a gist and ticket link to the map's Decisions-so-far.
