# 5. Resumes own the job list, resume variants own matches

Status: accepted (2026-10-21); revised 2026-10-22

A profile holds resumes; a resume holds a title, candidate metadata, its job list with triage, and one or more resume variants. A variant holds Markdown and its structured resume, and may name a parent variant it was derived from (auto-tuning, manual edits, tailoring). Matches belong to a variant and a job, so variants of one resume are compared against the same job; triage belongs to the resume and a job, so there is one stage, note and label set per job whichever variant was used.

`resume_jobs` holds triage only; `matches` holds criterion assessments per `(variant_id, job_id)`, and composite foreign keys keep a match inside its resume's job list and its variant inside the same resume. Each resume has exactly one original variant (`parent_id` null), enforced by a partial unique index. Any variant can be matched against jobs in its resume's job list; which variants get matched is not decided here. There is no revision table and no "current variant" pointer: a derived variant is just another row.

Candidate metadata belongs to the resume, not the variant: improving the text does not change where the person lives or works. The structured resume carries no metadata. There is no candidate (person) table: a resume is not a person, and one user may keep resumes for one person's different directions or, when testing, for different people.

Resume and variant IDs are caller-supplied text, like job IDs (`djinni:853571`): fixtures, evals and the file store need stable names such as `local:alex-example`, and Restate uses them as idempotency and workflow keys. The ID is not part of candidate metadata. An original variant may reuse its resume's ID.

Rejected: one table of resume texts with a root pointer (a plain foreign key cannot require the target to be a root); a revision table with a current-revision pointer (a variant is already a full text; nothing needs a pointer). "Candidate" for the titled group (first version of this ADR): the word names a person, but the group is one of a user's resumes, not a person.
