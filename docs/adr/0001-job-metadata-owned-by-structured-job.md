# 1. Job metadata is owned by structured-job

Status: accepted (2026-10-17)

## Context

Jobs come from several sources: the Djinni crawler, synthetic eval jobs (`evals/generate_jobs.py`) and hand-written files. Matching will compare job conditions (work arrangement, candidate countries, languages, experience) with candidate metadata, so it needs one source-independent job metadata shape.

`crawler` and `structured-job` are both layer-0 packages and cannot import each other (`.dependency-cruiser.cjs`).

## Decision

`structured-job` owns `jobMetadataSchema` / `JobMetadata`: required `id`, `title`, `company`, `url`, `datePosted` and `lastFetchedAt`, plus optional source-independent fields (salary, employmentType, locationTypes, candidateCountries, offices, languages, experienceMonths, specializations, companyType, industry). Parsing strips source-specific fields.

Job sources do not import it. Their frontmatter is a structural superset of it (e.g. `DjinniJobFrontmatter`), checked where apps hand a job document to `structured-job`, by parsing with `jobMetadataSchema`.

Shared vocabularies (employment type, location type, CEFR levels, ISO codes) stay duplicated as literal unions in each producer and in candidate metadata, until a package needs a single source; parsing catches drift.

## Consequences

- New job sources conform to `JobMetadata` without depending on `structured-job`.
- Source-specific fields (Djinni skill/domain experience, considered experience, test task) stay out of the generic type.
- Salary keeps both forms the crawler writes: a published range, or a source-relative level.
