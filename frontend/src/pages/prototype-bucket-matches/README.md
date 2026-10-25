# Shared jobs and resume versions prototype

Open [the prototype](http://localhost:47381/prototype-bucket-matches).
Run `bun run frontend:dev` from the repository root if the existing frontend
server is not already running.

## Chosen design

**C replaces A/B:** one user-wide job list and shared triage, with optional resume
views. The version comparison stays a table. No ownership switcher remains.

List metrics stay on one line. When a resume has multiple versions, a hoverable
trophy button appears after the metrics on the right. Its light tooltip on hover or
keyboard focus shows the winning resume
and version. The attribution variant switcher has been removed.

- **Resume:** a titled collection, e.g. Backend engineer.
- **Version:** a concrete document, e.g. Original or Python-focused.
- **Job triage:** user-wide star, hidden state, pipeline stage, note
  and labels. Filtering by resume never copies or resets this state.
- **Match:** one version's assessments, evidence, questions and scores for a job.

Resume views in the sidebar filter jobs. “Resume to compare” inside the job
changes only the detail comparison, never list membership, scores or sorting.
“Best match” sorts by the highest combined score within the sidebar scope,
highest first; missing/pending scores sort last. List metrics come from the
same winning version, independently of the detail comparison.
Scores are mock fixtures, not a proposed formula;
the backend will define how the metrics combine.

## Chosen resume scope UI: B · Score chips

All resumes shows each resume's score on one line, without trophy icons.
Hover/focus gives its full metric breakdown and best version; click inspects
that resume. Selecting a sidebar resume shows its full metrics row with the
best-version tooltip at the end.

Opening a job initially inspects the highest-scoring version within the sidebar
scope. Changing the detail comparison never changes list scores or sorting.
The alternative layouts, URL variant selector and floating switcher are removed.

## Triage parity with `/dev-triage`

Reuses the existing controls and action/undo implementation:

- Inbox, Starred, All jobs and Hidden folders, with scoped counts.
- Applied, Interviewing, Offer, Accepted, Rejected and Withdrawn stages.
- Colored label filters and job labels; the label “+” is a disabled placeholder.
- Job selection, check-all and bulk stage/label/star/hide actions.
- Search, clear search, Newest / Best match sorting.
- Read/unread controls and the U shortcut remain as no-ops. Every job stays
  unread, including after opening, triage changes and undo.
- Undo notifications for stage, label and hide changes; automatic advancement
  when an action moves the open job out of its folder.
- Job toolbar, previous/next navigation, close/back, keyboard shortcuts and help.
- Posting metadata/link, labels, salary, full job text and last-fetched timestamp.
- Notes saved on blur or Cmd/Ctrl+Enter; notes belong to the job, not the version.
- Version table with separate CV relevance and seniority scores, selected
  evidence and questions, and explicit missing/pending states.
- Mobile resume/folder pickers and list/detail navigation.

## Try it

1. Fans API appears in both resume views. Star it, label it, add a note, or move
   it to Applied. Switch views and folders to see the same shared triage.
2. Choose Python-focused and TypeScript-focused versions. Evidence and questions
   follow the selected version; list scores and best-match sorting keep the
   highest-scoring version within the sidebar scope. Notes remain shared.
3. Compare Full-stack engineer against Northstar: the job stays in the shared
   list, but no match is fabricated for an unevaluated version.
4. Latest edit is not evaluated for Fans API and pending for Northstar.
5. Check several jobs and change their stage or hide them; try Undo.

Fixtures start with Fans API in Inbox, Northstar Applied/starred with a note,
and Pixelworks Interviewing with a Referral label.

## Deliberate limits

Everything is fictional and in memory. Reload resets all state. No backend
requests, actual applications, matching jobs, storage or database migrations.

Prototype-owned types and identifiers use Resume / ResumeVersion. Existing
`dev-triage` contracts still call the collection `ResumeBucket` and the document
`Resume`; the private adapter maps them explicitly. A fixed legacy list-owner
key adapts its reducer to one user-wide list. Production terminology, backend
and schema are not renamed by this prototype.

Reusable triage components have optional rendering slots; their defaults preserve
`/dev-triage`. `/` remains unchanged. The historical prototype URL is retained.

Throwaway source is captured on `prototype/bucket-matches`.
