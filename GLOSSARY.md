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

**Job document**:
A job description as Markdown, together with its job metadata.

**Structured job**:
A job document prepared for matching: its criterions with evidence quotes.
