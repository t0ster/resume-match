# 5. Resume variants own the job list and matches

Status: accepted (2026-10-21); revised 2026-10-22: the job list and triage moved from the resume to the resume variant

A profile holds resumes; a resume holds a title, facts the text usually omits (country, accepted employment types and work arrangements, languages) and one or more resume variants. A variant holds Markdown, its structured variant and its job list, and may name a parent variant it was derived from (auto-tuning, manual edits, tailoring). Matches and triage belong to a variant and a job.

One `resume_variant_jobs` row per `(variant_id, job_id)` holds the match and the triage; there is no resume-level job table. Each resume has exactly one original variant (`parent_id` null), enforced by a partial unique index. There is no revision table and no "current variant" pointer: a derived variant is just another row.

These facts belong to the resume, not the variant: improving the text does not change where the person lives or works. The structured variant carries none of them. There is no candidate (person) table: a resume is not a person, and one user may keep resumes for one person's different directions or, when testing, for different people.

Resume and variant IDs are caller-supplied text, like job IDs (`djinni:853571`): fixtures, evals and the file store need stable names such as `local:alex-example`, and Restate uses them as idempotency and workflow keys. The ID is not one of these facts. An original variant may reuse its resume's ID.

Rejected: one table of resume texts with a root pointer (a plain foreign key cannot require the target to be a root); a revision table with a current-revision pointer (a variant is already a full text; nothing needs a pointer). "Candidate" for the titled group (first version of this ADR): the word names a person, but the group is one of a user's resumes, not a person.
