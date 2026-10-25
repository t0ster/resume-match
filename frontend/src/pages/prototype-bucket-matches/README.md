# Bucket matches UI prototype

**Question:** how should one job show the matches for every resume in a bucket,
and let the user select a resume to inspect its evidence and questions?

Run `bun run frontend:dev` from the repository root (reuse the existing frontend
server when running).

Open [the prototype](http://localhost:47381/prototype-bucket-matches).
The comparison table aligns criteria counts, CV relevance and seniority scores.
Select a resume or score to inspect its match below. State resets on reload.

Try selecting Python-focused and TypeScript-focused: their evidence and questions
differ. Latest edit has no match for Fans API and a pending match for Northstar.
Neither state borrows another resume's scores. Posting quality belongs to the job.

Everything is fictional and in memory. No backend calls, mutations, storage,
automatic matching, or changes to `/` and `/dev-triage`.

Job-list and triage ownership (user vs bucket) remains **undecided**. This prototype
compares one bucket only; it does not select a winning resume automatically or
make a persistence/schema decision.

**Chosen layout:** comparison table. Scorecards, the resume rail and the layout
switcher were removed. Throwaway source is captured on `prototype/bucket-matches`.
