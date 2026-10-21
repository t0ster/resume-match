# 1. Structured-job owns the job contract

Status: accepted (2026-10-17); revised 2026-10-21

`structured-job` owns `jobSchema` / `Job`: the posting facts the `jobs` table stores as columns (ID, title, company, URL, dates, offline, salary, employment type, work arrangements, candidate countries), the description Markdown, and the structured job (`null` until extracted). Job sources convert their own documents to it in `job-sources` (`sourceDocumentToJob`); the source's frontmatter is kept as-is in `jobs.meta`.

Source-independent fields without a column (offices, languages, experience, specializations, company type, industry) are not part of the contract: nothing read them, and keeping them meant storing a second, unread copy of the source's facts. They remain available in `jobs.meta`. A field joins the contract, with a column, when a reader needs it.

The structured job no longer carries metadata: extraction reads only Markdown, and callers already hold the job ID.

Shared vocabularies (employment type, location type, CEFR levels, ISO codes) stay duplicated as literal unions in each producer, in candidate metadata and in the database schema, until a package needs a single source; parsing catches drift.
