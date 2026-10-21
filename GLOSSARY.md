# resume-match

Matching candidates' resumes to job descriptions: criterion by criterion with evidence, plus scored classifiers.

## Language

### Candidates

**Candidate**:
A person applying for one kind of role, as one of the user's profile entries: a candidate title, candidate metadata, resumes and a job list. One real person applying in two directions is two candidates.
_Avoid_: Persona, track

**Candidate title**:
The user's own label for a candidate, e.g. "Backend engineer"; not used for matching.
_Avoid_: Resume title

**Candidate metadata**:
Facts about a candidate that a resume usually omits, such as country, accepted work arrangements and languages.

**Resume**:
One version of a candidate's resume as Markdown, with its structured resume once ready. A resume may have a parent resume it was derived from; the root resume has none and is the one matched against the job list.
_Avoid_: Candidate document, resume document, CV, revision

**Structured resume**:
A resume prepared for matching: its numbered lines and its roles as stated; independent of the current date.
_Avoid_: Structured candidate, prepared resume

**Stated role**:
One job in a resume, with the dates the resume states; a current role has no end date.

**Timeline**:
The stated roles resolved as of a month, with their durations and total experience; computed when needed, never stored.

### Jobs

**Job source**:
A site jobs are taken from, such as Djinni; its pages are scraped and its own vocabulary is converted to jobs.

**Job**:
A job posting from a job source: its description as Markdown, posting facts such as title, company, salary and work arrangements, and, once computed, its structured job and job classifier results.
_Avoid_: Job document, job metadata

**Structured job**:
A job's criterions, each with the description quotes it rests on; extracted once and shared by every resume matched against the job.

**Job list**:
The jobs considered for one candidate, each with its triage.

### Matching

**Match**:
A resume assessed against one job: its criterion assessments as of a month, and its resume–job classifier results.
_Avoid_: Fit, screening result

**Criterion assessment**:
One job criterion judged against a resume: met, not met or unknown, with the resume lines it rests on and why.
_Avoid_: Criterion match

**Triage**:
The user's handling of one job for one candidate: whether it was seen, its stage, star, hidden state, note and labels.
_Avoid_: Fit
