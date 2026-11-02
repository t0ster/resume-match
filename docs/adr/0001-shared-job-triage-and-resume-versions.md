# Shared job triage; matches per resume version

Status: accepted (2026-10-25)

## Context

A user keeps several resumes (titled collections such as "Backend engineer"),
each with concrete documents. Triage (stage, star, hidden, note, labels) was
stored per document and job, so the same job could be "Applied" under one resume
and "Inbox" under another. Users apply to a job once, whichever resume they use.

## Decision

- Job triage belongs to the user and job; resumes score the shared job list;
  a resume scope shows every job.
- Matches belong to a resume version and job.
- A job stays in the user's list after its last matching resume is deleted;
  its triage is kept.
- Candidate facts and preferences (country, languages, employment types, work
  arrangements) belong to the profile, not a resume.
- Vocabulary: Resume = collection; Resume version = document. Code and schema
  use the same meanings as the UI.

## Consequences

- Existing per-resume triage was merged once (see
  `.scratch/resume-versions-shared-triage/spec.md`); per-resume stages cannot be
  recovered afterwards.
- Per-resume pipelines (e.g. testing different people's resumes in one account)
  are no longer supported; one profile represents one job seeker.
- Resume scopes first filtered the job list to the jobs their resume had a
  match for, so a new resume showed an empty list (#19). A resume scope now
  shows every job and only selects which matches are shown and scored; jobs it
  has no match for appear without a badge.
