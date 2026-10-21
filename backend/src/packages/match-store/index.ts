import type { MarkdownWithMeta } from "#lib/markdown";
import type { ClassifierId, ClassifierResult } from "#packages/classify";
import type { CriterionAssessment } from "#packages/matching-core";
import type { Job, StructuredJob } from "#packages/structured-job";
import type { StructuredVariant } from "#packages/structured-variant";

/**
 * Where a classifier result is stored: shared by all resumes of a job, or owned by one
 * resume–job pair. The store does not know which classifiers use which key.
 */
export type ClassifierResultKey = { jobId: string } | { resumeId: string; jobId: string };

/**
 * One resume matched against one job: one match per job criterion in job order, no overall
 * score. Criterion and evidence references resolve against the stored structured job and resume.
 */
export interface MatchResult {
  jobId: string;
  resumeId: string;
  matches: CriterionAssessment[];
}

/** Stored source documents, their structured forms, and results; missing reads return undefined. */
export interface MatchStore {
  /** Sorted resume IDs with a source document. */
  listResumes(): Promise<string[]>;
  /** Sorted job IDs with a source document. */
  listJobs(): Promise<string[]>;
  /** Source resume Markdown with its frontmatter as written. */
  getResumeDocument(resumeId: string): Promise<MarkdownWithMeta | undefined>;
  /** Resume lines and stated roles. */
  getStructuredVariant(resumeId: string): Promise<StructuredVariant | undefined>;
  /** The source job document converted to a job, with its stored structured job (null when absent). */
  getJob(jobId: string): Promise<Job | undefined>;
  /**
   * Sorted, unique job tags shared by all resumes.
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
  /** Assessments for one resume–job pair. */
  getMatch(resumeId: string, jobId: string): Promise<MatchResult | undefined>;
  /** Overwrites the source resume. */
  saveResumeDocument(resumeId: string, document: MarkdownWithMeta): Promise<void>;
  /** Overwrites the structured variant. */
  saveStructuredVariant(resumeId: string, structured: StructuredVariant): Promise<void>;
  /**
   * Overwrites the source job document, keyed by its job ID. Frontmatter is stored as the source
   * wrote it (`source` selects the conversion); rejects documents that do not convert to a job.
   */
  saveJobDocument(document: MarkdownWithMeta): Promise<void>;
  /** Overwrites a job's extracted criterions and evidence. */
  saveStructuredJob(jobId: string, structured: StructuredJob): Promise<void>;
  /** Overwrites assessments, keyed by the result's resume and job IDs. */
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
