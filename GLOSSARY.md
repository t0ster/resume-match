# resume-match

Matching resumes to jobs: criterion by criterion with evidence, plus scored classifiers.

## Language

### Profiles and resumes

**Profile**:
One job seeker: candidate facts the resume text usually omits (country, languages) and preferences (accepted employment types and work arrangements). Owns the user's resumes, job list and triage.
_Avoid_: Account, candidate

**Resume**:
A titled collection of one user's resume versions, e.g. one per kind of role. Its title is the user's own label, e.g. "Backend engineer"; not used for matching. It has its original version and any versions derived from it.
_Avoid_: Resume bucket, persona, track, resume group

**Resume version**:
One concrete resume text in a resume, as Markdown. Its text status is extracting until the Markdown is stored, then ready, or failed, e.g. a PDF without text; its resume analysis has its own status. A version is matched once its text and its resume analysis are ready, against the profile's imported jobs not excluded by its job list. Each version has a required title, e.g. "Original" or "Tuned for fintech"; the title can be renamed, the text never changes. A non-matchable version is never matched; its status is its text status. A non-original version can be created non-matchable, kept only for export: never analyzed, its Markdown is edited in place until it is saved for matching, which is one-way and fixes its text. Matching of any matched version, the original included, can be stopped: it becomes non-matchable, its text stays fixed, and its stored matches are kept and still score the job list. Resuming it computes only what is missing. Every other version is added from Markdown or an uploaded file and has the original version as its parent, one level deep. The caller generates each non-original version's ID; version IDs share one namespace with resume IDs, and a deleted version's ID is never reused. Non-original versions are soft-deleted on their own (repeats succeed; a deleted version is never read or undeleted); the original goes only with its resume. HTTP responses identify each version and show its status: processing while its text or resume analysis is computed, ready once both are, failed when either failed; a resume's own status is its original version's.
_Avoid_: Resume variant, revision, CV

**Original version**:
The resume version a resume was created with, titled "Original"; it has no parent, shares its resume's ID and cannot be deleted on its own. Its matching scope is always global.
_Avoid_: Original variant, root resume

**Matching scope**:
A resume version's eligible jobs within the profile's import log: global includes every imported job; job-scoped includes only its named job, once imported. A job-scoped version can be promoted to global matching without changing its text, analysis or existing matches; promotion cannot be reversed.

**Resume analysis**:
A resume version's structured resume, computed from its Markdown, with its analysis status: processing, ready once the structured resume is stored, or failed.

**Structured resume**:
A resume prepared for matching: its numbered lines and its roles as stated; independent of the current date.
_Avoid_: Structured variant, structured candidate, prepared resume

**Resume template**:
One of the fixed layouts a resume version can be exported in, the same for all users; the user picks one per export. All templates require the same fields, so a version fits every template or none: it must state every field they require and have no section they lack. A template may leave a required field out, e.g. C omits Technologies and Languages.
_Avoid_: User's template, theme

**Stated role**:
One job in a resume, with the dates the resume states; a current role has no end date.

**Timeline**:
The stated roles resolved as of a month, with their durations and total experience; computed when needed, never stored.

### Jobs

**Job source**:
A site jobs are taken from, such as Djinni; its pages are scraped and its own vocabulary is converted to jobs.

**Job**:
A job posting from a job source, identified by its job ID; its posting and its job analysis are separate.
_Avoid_: Job document, job metadata

**Posting**:
A job's source facts (title, company, URL, dates, salary, employment and location types, candidate countries) and its job Markdown; no analysis.

**Job Markdown**:
The source Markdown stored for a job, which extraction and classifiers read; from Djinni, the posting's title, company and description body.
_Avoid_: Job description, description Markdown

**Job analysis**:
A job's structured job and its job classifier results, computed from the job Markdown: the job classifiers on import, the structured job on the job's first requested assessment.

**Structured job**:
A job's criterions, each with its own description and the job Markdown quotes it rests on; extracted once, when an assessment of the job is first requested, and shared by every resume assessed against the job.

**Job list**:
The jobs a profile curates: one job list entry per imported job, added after the import, with its triage and the matches of the user's resumes. A resume scope lists every job, scored and sorted by that resume's matches; scopes never change triage. Deleting a job from the trash removes it from the job list for good, even if it is imported again; the job itself remains. Matching skips the profile's deleted, trashed and archived jobs, even for a version scoped to that job, and starts no new work for them; work already started on an assessment finishes. Restoring, unarchiving or setting a stage brings a job back into matching, which then computes only missing match classifier results; assessments are only ever requested.

**Import**:
A user's submission of seeds and every import page found from them. It is running while any import page is queued, finished otherwise; its status and counts are derived from its pages. Stopping it fails its queued pages; retrying it queues its failed pages again. A job page's job is new when this import recorded it in the import log first; the job list entry, job analysis and matching follow on their own.
_Avoid_: Upload, crawl, import batch

**Seed**:
One URL the user submitted in an import: a job page or an index page of a supported site. An import with any other URL is rejected whole. Or one submitted posting.
_Avoid_: Start URL

**Import page**:
One URL an import visits: a seed or a link found on an index page; a job page or an index page, visited once per import (the first to find it wins). It is queued until visited, then done (a job page with its job, new or already imported; an index page with its links found) or failed with a reason. A submitted posting's page is stored instead of visited; retrying its import never queues it again.

**Submitted posting**:
A job posting the user submits as Job Markdown with its facts (URL, title, company, optionally salary and the rest) instead of a URL, for sites without a job scraper. Its job ID is `submitted:<site>:<id>` from the site's own job ID when given, else from its normalized URL, so resubmitting it finds the stored job; the first submission's Job Markdown wins. A posting on a supported site is rejected: import it by URL.
_Avoid_: Manual job, pasted job, generic source

**Index page**:
A page listing links to job pages and other index pages, including its own next page, e.g. a Djinni search results page.
_Avoid_: Search page, listing

**Import log**:
The jobs each profile has imported: the outer boundary of matching, narrowed by each version's matching scope and by the jobs its job list excludes (deleted, trashed or archived).

**Job list entry**:
One job in the job list: its triage, its artifacts and one match per resume that has one, its best version's (highest CV relevance), none when the job's resumes were deleted, each with its assessment status; its detail also shows every version's match.

### Matching

**Match**:
One resume version's match classifier results and criterion assessments for one job. Its match classifier results are computed automatically once the version's resume analysis is ready, each stored on its own. Its criterion assessments, as of a month, are computed only when the user requests an assessment of the job for the resume, extracting the job's structured job first when absent; they are stored whole or absent. Its assessment status is none until requested, processing while the criterion assessments are computed, ready once they are stored, and failed when computing them (or the structured job) ended without them; requesting again retries a failed one. Shown per resume.
_Avoid_: Fit, screening result

**Match list item**:
What the job list shows of a match: its assessment status (none until requested), as-of month, criterion counts and match classifier results.

**Classifier**:
A model judgment scored 0–1. A job classifier reads only the job Markdown and is part of the job analysis; a match classifier reads the resume and the job Markdown and is stored with the match.
_Avoid_: Resume–job classifier

**Criterion assessment**:
One job criterion judged against a resume: met, not met or unknown, with the resume lines it rests on and why.
_Avoid_: Criterion match

**Triage**:
The user's handling of one job, shared by all their resumes: whether it was seen, its stage and applied version, star, whether it is archived, whether it is in the trash and labels.
_Avoid_: Fit

**Artifact**:
A record the user attaches to one job list entry; part of the entry, not its triage. A note (private, never communicated), a message (one message, sent or received: a cover letter, outreach, a recruiter's reply, a rejection, feedback) or a transcript (a recorded live conversation, both sides: an interview, a call). It has a Markdown body, an optional title and an optional date, the day it happened rather than the day it was entered; an entry has any number, newest first by date, else by when they were added. A job's conversation is its messages in that order. Everything, kind and direction included, is editable; deletion is final. Artifacts never mark a job seen or change its triage, and stay readable and editable in the trash and the archive; a job deleted from the trash keeps them, like its triage, but they are never read or changed again.
_Avoid_: Attachment, document, note

**Trash**:
Where the user puts jobs they no longer want to see; they leave every other folder and stay until restored or deleted. Deleting from the trash is final.
_Avoid_: Hidden

**Archive**:
Where the user puts jobs that need no more attention in the inbox but are worth keeping; they leave the inbox and stay in every other folder until unarchived or their stage is set.

**Stage**:
Where a job stands in the user's application pipeline: applied, interviewing, offer, accepted (the user took the offer), rejected (the employer turned the user down) or withdrawn (the user pulled out, including declining an offer). An untriaged job has no stage.
_Avoid_: Status

**Applied version**:
The resume version the user applied to a job with, part of its triage: recorded when moving the job to applied or any time after, changed or cleared on its own, and kept whatever the stage becomes. Only one of the user's live versions can be recorded; a version deleted afterwards stays recorded as deleted.
_Avoid_: Applied with, submitted resume
