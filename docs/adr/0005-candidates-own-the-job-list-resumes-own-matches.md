# 5. Candidates own the job list, resumes own matches

Status: accepted (2026-10-21)

A profile holds candidates; a candidate holds its candidate metadata, its job list with triage, and one or more resumes. A resume holds Markdown and its structured resume, and may name a parent resume it was derived from (auto-tuning, manual edits, tailoring). Matches belong to a resume and a job, so variants of one candidate are compared against the same job; triage belongs to the candidate and a job, so there is one stage, note and label set per job whichever resume was used.

`candidate_jobs` holds triage only; `matches` holds criterion assessments per `(resume_id, job_id)`, and composite foreign keys keep a match inside its candidate's job list and its resume inside the same candidate. Each candidate has exactly one root resume (`parent_id` null), enforced by a partial unique index; the root is the one matched against the job list. There is no revision table and no "current resume" pointer: a variant is just another resume.

Candidate metadata belongs to the candidate, not the resume: improving a resume changes its text, not where the person lives or works. The structured resume carries no metadata.

Candidate and resume IDs are caller-supplied text, like job IDs (`djinni:853571`): fixtures, evals and the file store need stable names such as `local:alex-example`, and Restate uses them as idempotency and workflow keys. The candidate ID is no longer part of candidate metadata. A root resume may reuse its candidate's ID.

Rejected: one `resumes` table with a root pointer (a plain foreign key cannot require the target to be a root); a revision table with a current-revision pointer (a variant is already a full resume; nothing needs a pointer).
