# Bucket matches UI prototype

**Question:** should jobs belong to the user, to a resume bucket, or to a shared
library with bucket-specific views? What should navigation look like in each case?

Run `bun run frontend:dev` from the repository root (reuse the existing frontend
server when running).

- [A · One user-wide list](http://localhost:47381/prototype-bucket-matches?variant=user):
  all three jobs stay visible. Bucket selection lives above the match table and
  changes only the comparison, not the list or application status.
- [B · Separate bucket lists](http://localhost:47381/prototype-bucket-matches?variant=bucket):
  select a workspace in the sidebar. Each bucket has its own two-job list,
  resume table and independent application status.
- [C · Shared list, bucket views](http://localhost:47381/prototype-bucket-matches?variant=views):
  start with all three jobs or filter by a bucket. Bucket views overlap; they
  share application status. The comparison bucket can still be chosen separately.

Use the floating arrows (or left/right outside controls) to switch proposals.
The URL preserves the proposal; switching proposals or reloading resets mock
interactions so one option cannot contaminate another.

## Try the trade-off

1. Open Fans API, which appears in both buckets. Mark it Applied.
2. Switch from Backend engineer to Full-stack engineer:
   - A: all jobs remain; Applied is shared.
   - B: Northstar disappears, Pixelworks appears; Fans API is still Inbox here.
     Return to Backend engineer to see its independent Applied status.
   - C: the view filters the shared list; Fans API remains Applied in either view.
3. In A or C, open Northstar and compare Full-stack engineer. The job stays
   visible, but this bucket has no match results for it.
4. Select Python-focused or TypeScript-focused to inspect their own evidence.
   Latest edit has no match for Fans API and a pending match for Northstar.

The previously chosen comparison **table is retained in every option**. These
are job-list ownership variants, not a return to scorecards or a resume rail.
Posting quality is still job-level; missing matches never borrow another
resume's scores or evidence.

Everything is fictional and in memory. Applied/Inbox is a local demonstration,
not a complete application pipeline. No backend calls, real mutations, storage,
automatic matching, or changes to `/` and `/dev-triage`.

Job-list and triage ownership remains **undecided**. The demo does not select a
winning resume automatically or make a persistence/schema decision.

List scope and triage sharing are separate decisions: B deliberately tries
independent status, but bucket-specific lists could also share status.

Throwaway source is captured on `prototype/bucket-matches`.
