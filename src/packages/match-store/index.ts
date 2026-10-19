import type { MarkdownWithMeta } from "@/lib/markdown";
import type { ClassifierId, ClassifierResult } from "@/packages/classify";
import type { MatchResult } from "@/packages/matching";
import type { CandidateMetadata, CandidateResume } from "@/packages/structured-candidate";
import type { JobMetadata, StructuredJob } from "@/packages/structured-job";

type JobClassifierId = Exclude<ClassifierId, "cv-relevance">;

/** Stored source documents, prepared matching inputs, and results; missing reads return undefined. */
export interface MatchStore {
  /** Sorted candidate IDs with a source document. */
  listCandidates(): Promise<string[]>;
  /** Sorted job IDs with a source document. */
  listJobs(): Promise<string[]>;
  /** Source resume Markdown and candidate metadata. */
  getCandidateDocument(
    candidateId: string,
  ): Promise<MarkdownWithMeta<CandidateMetadata> | undefined>;
  /** Prepared resume lines and role timeline. */
  getStructuredCandidate(candidateId: string): Promise<CandidateResume | undefined>;
  /** Source job Markdown and job metadata. */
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
  /** Overwrites the prepared resume, keyed by its metadata ID. */
  saveStructuredCandidate(candidate: CandidateResume): Promise<void>;
  /** Overwrites the source job, keyed by its metadata ID. */
  saveJobDocument(document: MarkdownWithMeta<JobMetadata>): Promise<void>;
  /** Overwrites extracted criterions, keyed by job metadata ID. */
  saveStructuredJob(job: StructuredJob): Promise<void>;
  /** Overwrites assessments, keyed by the result's candidate and job IDs. */
  saveMatch(match: MatchResult): Promise<void>;
  /** A job classifier result shared by all candidates. */
  getJobClassifier<K extends JobClassifierId>(
    jobId: string,
    classifier: K,
  ): Promise<ClassifierResult<K> | undefined>;
  /** Overwrites a shared job classifier result. */
  saveJobClassifier(jobId: string, result: ClassifierResult<JobClassifierId>): Promise<void>;
  /** Resume relevance for one candidate–job pair. */
  getCvRelevance(
    candidateId: string,
    jobId: string,
  ): Promise<ClassifierResult<"cv-relevance"> | undefined>;
  /** Overwrites resume relevance for one candidate–job pair. */
  saveCvRelevance(
    candidateId: string,
    jobId: string,
    result: ClassifierResult<"cv-relevance">,
  ): Promise<void>;
}
