# resume-match

Matching candidates' resumes to job descriptions: criterion by criterion with evidence, plus scored classifiers.

## Language

### Resumes

**Resume**:
One of the user's resumes: a resume title, candidate metadata, resume variants and a job list. A user may keep several, e.g. one per kind of role, or for different people when testing.
_Avoid_: Candidate, persona, track, CV

**Resume title**:
The user's own label for a resume, e.g. "Backend engineer"; not used for matching.

**Resume variant**:
One text version of a resume as Markdown, with its structured resume once ready. A variant may have a parent variant it was derived from, e.g. by auto-tuning or editing; the original variant has none. Any variant can be matched against jobs in its resume's job list.
_Avoid_: Revision, version, resume document

**Original variant**:
The variant a resume was created with; it has no parent.
_Avoid_: Root resume

**Candidate**:
The person behind a resume; not stored on its own.

**Candidate metadata**:
Facts about the candidate that a resume usually omits, such as country, accepted work arrangements and languages; kept on the resume.

**Structured resume**:
A resume variant prepared for matching: its numbered lines and its roles as stated; independent of the current date.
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
A job's criterions, each with the description quotes it rests on; extracted once and shared by every resume variant matched against the job.

**Job list**:
The jobs considered for one resume, each with its triage.

### Matching

**Match**:
A resume variant assessed against one job: its criterion assessments as of a month, and its variant–job classifier results.
_Avoid_: Fit, screening result

**Criterion assessment**:
One job criterion judged against a resume variant: met, not met or unknown, with the resume lines it rests on and why.
_Avoid_: Criterion match

**Triage**:
The user's handling of one job for one resume, whichever variant was used: whether it was seen, its stage, star, hidden state, note and labels.
_Avoid_: Fit
