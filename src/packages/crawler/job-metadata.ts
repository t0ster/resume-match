/**
 * Conversion of job source metadata to source-independent job metadata. Separate entry point
 * without database access, for readers of stored source documents.
 */
import type { DjinniJobMeta } from "@/packages/crawler-core";
import { type JobMetadata, jobMetadataSchema } from "@/packages/structured-job";

const lower = <T extends string>(value: T) => value.toLowerCase() as Lowercase<T>;

/**
 * Converts a job's source metadata to validated `JobMetadata`, dispatching on its `source`.
 * Synthetic jobs (`evals/generate_jobs.py`) use Djinni's shape. Throws on unknown sources or
 * metadata that does not convert to valid `JobMetadata`.
 */
export function sourceJobMetadata(metadata: Record<string, unknown>): JobMetadata {
  switch (metadata.source) {
    case "djinni":
    case "synthetic":
      return jobMetadataSchema.parse(djinniJobMetadata(metadata as unknown as DjinniJobMeta));
    default:
      throw new Error(`Unknown job source ${JSON.stringify(metadata.source)}`);
  }
}

function djinniJobMetadata(metadata: DjinniJobMeta): JobMetadata {
  const { salary } = metadata;
  return {
    id: metadata.id,
    title: metadata.title,
    company: metadata.company,
    url: metadata.url,
    datePosted: metadata.datePosted,
    lastFetchedAt: metadata.lastFetchedAt,
    salary: salary && ("level" in salary ? salary : { ...salary, period: lower(salary.period) }),
    employmentType: metadata.employmentType && lower(metadata.employmentType),
    locationTypes: metadata.locationTypes?.map(lower),
    candidateCountries: metadata.candidateCountries,
    offices: metadata.offices,
    languages:
      metadata.languages &&
      Object.fromEntries(
        Object.entries(metadata.languages).map(([code, level]) => [code, lower(level)]),
      ),
    experienceMonths: metadata.experienceMonths,
    specializations: metadata.specializations,
    companyType: metadata.companyType && lower(metadata.companyType),
    industry: metadata.industry,
  };
}
