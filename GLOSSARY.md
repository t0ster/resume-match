# resume-match

Matching resumes to jobs: criterion by criterion with evidence, plus scored classifiers.

## Language

### Resumes

**Resume bucket**:
A titled group of one user's resumes: the original resume and those derived from it. A user may keep several, e.g. one per kind of role, or for different people when testing.
_Avoid_: Persona, track, resume group

**Resume bucket title**:
The user's own label for a resume bucket, e.g. "Backend engineer"; not used for matching.

**Resume**:
One text version in a resume bucket as Markdown, with facts the text usually omits (country, accepted employment types and work arrangements, languages), its structured resume once ready, and its job list. A resume may have a parent resume it was derived from, e.g. by auto-tuning or editing; the original resume has none.
_Avoid_: Resume variant, revision, version, CV

**Original resume**:
The resume a resume bucket was created with; it has no parent.
_Avoid_: Original variant, root resume

**Structured resume**:
A resume prepared for matching: its numbered lines and its roles as stated; independent of the current date.
_Avoid_: Structured variant, structured candidate, prepared resume

**Stated role**:
One job in a resume, with the dates the resume states; a current role has no end date.

**Timeline**:
The stated roles resolved as of a month, with their durations and total experience; computed when needed, never stored.

### Jobs

**Job source**:
A site jobs are taken from, such as Djinni; its pages are scraped and its own vocabulary is converted to jobs.

**Job**:
A job posting from a job source: its job Markdown, posting facts such as title, company, salary and work arrangements, and, once computed, its structured job and job classifier results.
_Avoid_: Job document, job metadata

**Job Markdown**:
The source Markdown stored for a job, which extraction and classifiers read; from Djinni, the posting's title, company and description body.
_Avoid_: Job description, description Markdown

**Structured job**:
A job's criterions, each with its own description and the job Markdown quotes it rests on; extracted once and shared by every resume matched against the job.

**Job list**:
The jobs considered for one resume, each with its match, resume–job classifier results and triage.

**Job list entry**:
One job in a resume's job list: its match status, match, resume–job classifier results and triage. The match status is processing while matching runs or before any match, ready once a match is stored, failed when matching ended without one.

### Matching

**Match**:
A resume's criterion assessments against one job, as of a month; stored whole or absent.
_Avoid_: Fit, screening result

**Criterion assessment**:
One job criterion judged against a resume: met, not met or unknown, with the resume lines it rests on and why.
_Avoid_: Criterion match

**Triage**:
The user's handling of one job for one resume: whether it was seen, its stage, star, hidden state, note and labels.
_Avoid_: Fit
