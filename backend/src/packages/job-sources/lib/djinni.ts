import type { MarkdownWithMeta } from "#lib/markdown";
import type { DjinniJobMeta } from "#packages/job-scraper";
import type { jobSchema } from "#packages/structured-job";

const lower = <T extends string>(value: T) => value.toLowerCase() as Lowercase<T>;

/** Converts a Djinni job document (Markdown and Djinni frontmatter) to a job; see `JobSource`. */
export function documentToJob(document: MarkdownWithMeta): typeof jobSchema.Encoded {
  const { markdown } = document;
  // SAFETY: Djinni frontmatter has DjinniJobMeta's shape; callers decode the result with jobSchema.
  const metadata = document.metadata as unknown as DjinniJobMeta;
  const { salary } = metadata;
  return {
    id: metadata.id,
    title: metadata.title,
    company: metadata.company,
    url: metadata.url,
    datePosted: metadata.datePosted,
    lastFetchedAt: metadata.lastFetchedAt,
    offline: metadata.offline ?? false,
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
