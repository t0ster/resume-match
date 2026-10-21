# resume-match

Matching candidates' resumes to job descriptions, criterion by criterion, with evidence.

## Language

### Candidates

**Resume**:
A candidate's resume as Markdown, together with its candidate metadata.
_Avoid_: Candidate document, resume document, CV

**Resume title**:
The user's own label for one of their resumes, e.g. "Backend engineer"; not used for matching.

**Candidate metadata**:
Facts about a candidate that a resume usually omits, such as country, accepted work arrangements and languages; includes the candidate's ID.

**Structured candidate**:
A resume prepared for matching: its numbered lines and its roles as stated; independent of the current date.
_Avoid_: Prepared resume, candidate resume

**Stated role**:
One job in a resume, with the dates the resume states; a current role has no end date.

**Timeline**:
The stated roles resolved as of a month, with their durations and total experience; computed when needed, never stored.

### Jobs

**Job source**:
A site jobs are taken from, such as Djinni; its pages are scraped and its own vocabulary is converted to jobs.
_Avoid_: Crawler

**Job**:
A job posting from a job source: its description as Markdown, posting facts such as title, company, salary and work arrangements, and, once extracted, its structured job.
_Avoid_: Job document, job metadata

**Structured job**:
A job's criterions, each with the description quotes it rests on; extracted once and shared by every resume matched against the job.

### Matching

**Match**:
A resume assessed against one job as of a month: one criterion assessment per criterion of the job; either being matched or matched.
_Avoid_: Fit, screening result

**Criterion assessment**:
One job criterion judged against a resume: met, not met or unknown, with the resume lines it rests on and why.
_Avoid_: Criterion match

**Triage**:
The user's handling of one job for one resume: whether it was seen, its stage, star, hidden state, note and labels.
_Avoid_: Fit
