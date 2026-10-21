/**
 * Conversion of a job source document to a source-independent job. Separate entry point without
 * database access, for readers of stored source documents.
 */
import type { MarkdownWithMeta } from "#lib/markdown";
import type { DjinniJobMeta } from "#packages/crawler-core";
import { type Job, jobSchema } from "#packages/structured-job";

const lower = <T extends string>(value: T) => value.toLowerCase() as Lowercase<T>;

/**
 * Converts a job source document (Markdown and the source's own frontmatter) to a validated job,
 * dispatching on `metadata.source`: online, without a structured job. Synthetic jobs
 * (`evals/generate_jobs.py`) use Djinni's shape. Throws on unknown sources or metadata that does
 * not convert to a valid job.
 */
export function sourceDocumentToJob(document: MarkdownWithMeta): Job {
  const { markdown, metadata } = document;
  switch (metadata.source) {
    case "djinni":
    case "synthetic":
      // SAFETY: jobSchema validates the converted result; Djinni and synthetic frontmatter share DjinniJobMeta.
      return jobSchema.parse(djinniJob(markdown, metadata as unknown as DjinniJobMeta));
    default:
      throw new Error(`Unknown job source ${JSON.stringify(metadata.source)}`);
  }
}

function djinniJob(markdown: string, metadata: DjinniJobMeta): Job {
  const { salary } = metadata;
  return {
    id: metadata.id,
    title: metadata.title,
    company: metadata.company,
    url: metadata.url,
    datePosted: metadata.datePosted,
    lastFetchedAt: metadata.lastFetchedAt,
    offline: false,
    markdown,
    salary: salary
      ? "level" in salary
        ? salary
        : { ...salary, period: lower(salary.period) }
      : null,
    employmentType: metadata.employmentType ? lower(metadata.employmentType) : null,
    locationTypes: metadata.locationTypes?.map(lower) ?? [],
    candidateCountries: metadata.candidateCountries ?? [],
    structured: null,
  };
}
