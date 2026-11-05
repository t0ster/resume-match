import { DateTime } from "effect";

import type { MarkdownWithMeta } from "#lib/markdown";
import type { DjinniJobMeta } from "#packages/job-scraper/djinni.schema";
import type { jobSchema } from "#packages/structured-job/schema";

const lower = <T extends string>(value: T) => value.toLowerCase() as Lowercase<T>;

/**
 * Converts typed Djinni metadata and Markdown to an encoded job with its offline state and without
 * a structured job; the caller decodes it with `jobSchema`.
 */
export function documentToJob({
  markdown,
  metadata,
}: MarkdownWithMeta<DjinniJobMeta>): typeof jobSchema.Encoded {
  const { salary } = metadata;
  return {
    id: metadata.id,
    title: metadata.title,
    company: metadata.company,
    url: metadata.url,
    datePosted: DateTime.formatIso(metadata.datePosted),
    lastFetchedAt: DateTime.formatIso(metadata.lastFetchedAt),
    offline: metadata.offline ?? false,
    markdown,
    salary: salary
      ? "level" in salary
        ? salary
        : [{ ...salary, period: lower(salary.period) }]
      : null,
    employmentType: metadata.employmentType ? lower(metadata.employmentType) : null,
    locationTypes: metadata.locationTypes?.map(lower) ?? [],
    candidateCountries: metadata.candidateCountries ?? [],
    structured: null,
  };
}
