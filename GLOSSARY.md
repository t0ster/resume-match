# resume-match

Matching resumes to jobs: criterion by criterion with evidence, plus scored classifiers.

## Language

### Profiles and resumes

**Profile**:
One job seeker: candidate facts the resume text usually omits (country, languages) and preferences (accepted employment types and work arrangements). Owns the user's resumes, job list and triage.
_Avoid_: Account, candidate

**Resume**:
A titled collection of one user's resume versions, e.g. one per kind of role. Its title is the user's own label, e.g. "Backend engineer"; not used for matching. Today each resume has exactly one version, its original.
_Avoid_: Resume bucket, persona, track, resume group

**Resume version**:
One concrete resume text in a resume, as Markdown, with its structured resume once ready. Its status is processing while its Markdown (text extraction, profile) and structured resume (analysis, pipeline) are computed, ready once both are stored, and failed when either ended without its result, e.g. a PDF without text; only ready versions are matched. Once ready, a version is matched against the user's imported jobs automatically. A version may have a parent version it was derived from, e.g. by auto-tuning or editing; the original version has none. HTTP responses identify resumes, not resume versions; a resume shows its original version's status.
_Avoid_: Resume variant, revision, CV

**Original version**:
The resume version a resume was created with; it has no parent.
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
The jobs considered for one profile, each with its triage and the matches of the user's resumes. A job joins the job list when it is imported; once the job has its structured job, each of the user's ready resumes is matched against it. A resume scope filters it to the jobs its resume has a match for; scopes never change triage. Deleting a job from the trash removes it from the job list for good, even if it is imported again; the job itself remains.

**Import**:
A user's request to add jobs to their job list by their URLs. Each URL ends imported, once its job is fetched and its import recorded, or failed with a reason; structuring and matching follow on their own.
_Avoid_: Upload, crawl

**Job list entry**:
One job in the job list: its triage and one match per resume that has one (none when the job's resumes were deleted), each with its assessment status.

### Matching

**Match**:
A resume version's criterion assessments against one job, as of a month, with its match classifier results. The criterion assessments are stored whole or absent; each match classifier result is stored on its own. Its assessment status is processing while the criterion assessments are computed, ready once they are stored, and failed when computing ended without them. Shown per resume.
_Avoid_: Fit, screening result

**Classifier**:
A model judgment scored 0–1. A job classifier reads only the job Markdown and is stored with the job; a match classifier reads the resume and the job Markdown and is stored with the match.
_Avoid_: Resume–job classifier

**Criterion assessment**:
One job criterion judged against a resume: met, not met or unknown, with the resume lines it rests on and why.
_Avoid_: Criterion match

**Triage**:
The user's handling of one job, shared by all their resumes: whether it was seen, its stage, star, whether it is archived, whether it is in the trash, note and labels.
_Avoid_: Fit

**Trash**:
Where the user puts jobs they no longer want to see; they leave every other folder and stay until restored or deleted. Deleting from the trash is final.
_Avoid_: Hidden

**Archive**:
Where the user puts jobs that need no more attention in the inbox but are worth keeping; they leave the inbox and stay in every other folder until unarchived or their stage is set.

**Stage**:
Where a job stands in the user's application pipeline: applied, interviewing, offer, accepted (the user took the offer), rejected (the employer turned the user down) or withdrawn (the user pulled out, including declining an offer). An untriaged job has no stage.
_Avoid_: Status
