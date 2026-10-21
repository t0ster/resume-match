# 5. Resumes own their facts, job list and matches

A profile holds resume buckets; a bucket holds a title and one or more resumes. A resume holds Markdown, facts the text usually omits (country, accepted employment types and work arrangements, languages), its structured resume and its job list, and may name a parent resume it was derived from (auto-tuning, manual edits, tailoring). Matches and triage belong to a resume and a job.

Facts belong to the resume, not the bucket: one bucket may hold resumes aimed at different conditions, e.g. remote B2B from Ukraine and relocation to Poland full-time. The structured resume carries none of them. There is no candidate (person) table: a bucket is not a person, and one user may keep buckets for one person's different directions or, when testing, for different people.

One `resume_jobs` row per `(resume_id, job_id)` holds the match and the triage. Each bucket has exactly one original resume (`parent_id` null), enforced by a partial unique index. There is no revision table and no "current resume" pointer: a derived resume is just another row.

Bucket and resume IDs are caller-supplied text, like job IDs (`djinni:853571`): fixtures, evals and the file store need stable names such as `local:alex-example`, and Restate uses them as idempotency and workflow keys. An original resume may reuse its bucket's ID.

Rejected: one table of resume texts with a root pointer (a plain foreign key cannot require the target to be a root); a revision table with a current-revision pointer (a resume is already a full text; nothing needs a pointer).
