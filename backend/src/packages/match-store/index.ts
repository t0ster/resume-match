import type { MarkdownWithMeta } from "#lib/markdown";
import type { ClassifierId, ClassifierResult } from "#packages/classify";
import type { CriterionAssessment } from "#packages/matching-core";
import type { CandidateMetadata, StructuredCandidate } from "#packages/structured-candidate";
import type { Job, StructuredJob } from "#packages/structured-job";

/**
 * Where a classifier result is stored: shared by all candidates of a job, or owned by one
 * candidate–job pair. The store does not know which classifiers use which key.
 */
export type ClassifierResultKey = { jobId: string } | { candidateId: string; jobId: string };

/**
 * One candidate matched against one job: one match per job criterion in job order, no overall
 * score. Criterion and evidence references resolve against the stored structured job and candidate.
 */
export interface MatchResult {
  jobId: string;
  candidateId: string;
  matches: CriterionAssessment[];
}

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
  /** The source job document converted to a job, with its stored structured job (null when absent). */
  getJob(jobId: string): Promise<Job | undefined>;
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
  /** Assessments for one candidate–job pair. */
  getMatch(candidateId: string, jobId: string): Promise<MatchResult | undefined>;
  /** Overwrites the source resume, keyed by its metadata ID. */
  saveCandidateDocument(document: MarkdownWithMeta<CandidateMetadata>): Promise<void>;
  /** Overwrites the structured candidate, keyed by its metadata ID. */
  saveStructuredCandidate(candidate: StructuredCandidate): Promise<void>;
  /**
   * Overwrites the source job document, keyed by its job ID. Frontmatter is stored as the source
   * wrote it (`source` selects the conversion); rejects documents that do not convert to a job.
   */
  saveJobDocument(document: MarkdownWithMeta): Promise<void>;
  /** Overwrites a job's extracted criterions and evidence. */
  saveStructuredJob(jobId: string, structured: StructuredJob): Promise<void>;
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
