import type { MarkdownWithMeta } from "@/lib/markdown";
import type { ClassifierId, ClassifierResult } from "@/packages/classify";
import type { MatchResult } from "@/packages/matching-core";
import type { CandidateMetadata, StructuredCandidate } from "@/packages/structured-candidate";
import type { JobMetadata, StructuredJob } from "@/packages/structured-job";

/**
 * Where a classifier result is stored: shared by all candidates of a job, or owned by one
 * candidate–job pair. The store does not know which classifiers use which key.
 */
export type ClassifierResultKey = { jobId: string } | { candidateId: string; jobId: string };

/** Stored source documents, their structured forms, and results; missing reads return undefined. */
export interface MatchStore {
  /** Sorted candidate IDs with a source document. */
  listCandidates(): Promise<string[]>;
  /** Sorted job IDs with a source document. */
  listJobs(): Promise<string[]>;
  /** Source resume Markdown and candidate metadata. */
  getCandidateDocument(
    candidateId: string,
  ): Promise<MarkdownWithMeta<CandidateMetadata> | undefined>;
  /** Resume lines and stated roles. */
  getStructuredCandidate(candidateId: string): Promise<StructuredCandidate | undefined>;
  /** Source job Markdown and its frontmatter converted to job metadata. */
  getJobDocument(jobId: string): Promise<MarkdownWithMeta<JobMetadata> | undefined>;
  /**
   * Sorted, unique job tags shared by all candidates.
   * Untagged jobs return []; jobs without a source document return undefined.
   */
  getJobTags(jobId: string): Promise<string[] | undefined>;
  /**
   * Adds a job tag idempotently, trimming whitespace and preserving case.
   * Rejects blank tags and jobs without a source document.
   */
  addJobTag(jobId: string, tag: string): Promise<void>;
  /**
   * Removes a job tag idempotently, trimming whitespace and preserving case.
   * Rejects blank tags and jobs without a source document.
   */
  removeJobTag(jobId: string, tag: string): Promise<void>;
  /** Extracted job criterions and their evidence. */
  getStructuredJob(jobId: string): Promise<StructuredJob | undefined>;
  /** Assessments for one candidate–job pair. */
  getMatch(candidateId: string, jobId: string): Promise<MatchResult | undefined>;
  /** Overwrites the source resume, keyed by its metadata ID. */
  saveCandidateDocument(document: MarkdownWithMeta<CandidateMetadata>): Promise<void>;
  /** Overwrites the structured candidate, keyed by its metadata ID. */
  saveStructuredCandidate(candidate: StructuredCandidate): Promise<void>;
  /**
   * Overwrites the source job, keyed by its metadata ID. Frontmatter is stored as the source wrote
   * it (`source` selects the conversion); rejects frontmatter that does not convert to job metadata.
   */
  saveJobDocument(document: MarkdownWithMeta): Promise<void>;
  /** Overwrites extracted criterions, keyed by job metadata ID. */
  saveStructuredJob(job: StructuredJob): Promise<void>;
  /** Overwrites assessments, keyed by the result's candidate and job IDs. */
  saveMatch(match: MatchResult): Promise<void>;
  /** A classifier result stored under the key it was saved with. */
  getClassifierResult<K extends ClassifierId>(
    key: ClassifierResultKey,
    classifier: K,
  ): Promise<ClassifierResult<K> | undefined>;
  /** Overwrites a classifier result under its key. */
  saveClassifierResult<K extends ClassifierId>(
    key: ClassifierResultKey,
    result: ClassifierResult<K>,
  ): Promise<void>;
}
