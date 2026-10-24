/**
 * The import pipeline of one batch as a plan, without Restate: which steps run once others settle,
 * and the progress their outcomes produce. `JobImportBatch` runs each step the plan returns and
 * hands back each settled outcome, in any order.
 */
import { Result } from "effect";

import type { ImportBatch } from "../schema";
import type { FindJobError, ImportStepError, StructureJobError } from "./errors";
import { type JobClassifierId, jobClassifierIds } from "./store";

/** Safe progress messages by failure tag; error contents are never shown. */
const importFailureMessages = {
  UnsupportedJobSite: "Unsupported job site",
  NotAJobPageUrl: "Not a job page URL",
  JobPageNotFound: "Job page not found",
  JobPageUnavailable: "Job page could not be fetched",
  JobPageRequestRejected: "Job page request was rejected",
  JobPageUnreadable: "Job page could not be read",
  JobConversionFailed: "Job posting could not be converted",
  JobStoreFailed: "Job results could not be stored or loaded",
  JobStoreUnavailable: "Job results could not be stored or loaded",
  ModelUnavailable: "Model service is unavailable",
  ModelRequestRejected: "Model request was rejected",
  ModelRefused: "Model declined to process this content",
  ModelOutputInvalid: "Model returned an unusable result",
  StructuredJobEvidenceNotFound: "Extracted job evidence could not be verified",
} as const satisfies Record<ImportStepError["_tag"], string>;

/** Finds or fetches the job at one item's URL. */
type FindJobStep = { kind: "find-job"; index: number; url: string };
/** Extracts a job's structured job. */
type StructureJobStep = { kind: "structure-job"; jobId: string };
/** Computes one job classifier result. */
type ClassifyJobStep = { kind: "classify-job"; jobId: string; classifier: JobClassifierId };
/** Computes the results of the batch's ready resumes against a job with its structured job. */
type MatchJobStep = { kind: "match-job"; jobId: string };

/** One step of the plan; each runs once, and each object is the identity of its run. */
export type ImportBatchStep = FindJobStep | StructureJobStep | ClassifyJobStep | MatchJobStep;

/**
 * A step's outcome. Job classifier and matching outcomes are not reported, so they carry none: a
 * later import computes what is still absent.
 */
export type SettledImportBatchStep =
  | { step: FindJobStep; result: Result.Result<string, FindJobError> }
  | { step: StructureJobStep; result: Result.Result<void, StructureJobError> }
  | { step: ClassifyJobStep | MatchJobStep };

/** Steps to run next, and the batch's progress when it changed. */
export interface ImportBatchPlanUpdate {
  steps: ImportBatchStep[];
  progress?: ImportBatch;
}

/** A settled item's job: ready, or failed with a safe message. */
type SettledItemJob = Exclude<ImportBatch["items"][number]["job"], { status: "pending" }>;

/** A job within a batch: the items it serves, and its outcome once its structure step settled. */
interface BatchJob {
  indexes: number[];
  outcome?: SettledItemJob;
}

/**
 * Finds or fetches each URL's job and prepares it once, however many URLs lead to it: its
 * structured job and each job classifier result. Once the job has its structured job it is
 * matched, without waiting for job classifiers.
 *
 * An item is ready once its job has its structured job; failed when finding the job or its
 * structured job failed. The batch completes once every step settled.
 */
export class ImportBatchPlan {
  #progress: ImportBatch;
  readonly #jobs = new Map<string, BatchJob>();
  readonly #outstanding = new Set<ImportBatchStep>();
  #started = false;

  /** Plans a just-submitted, running batch. */
  constructor(batch: ImportBatch) {
    this.#progress = batch;
  }

  /** The batch's progress so far. */
  get progress(): ImportBatch {
    return this.#progress;
  }

  /** Whether every step returned so far settled; then the batch is completed. */
  get settled(): boolean {
    return this.#outstanding.size === 0;
  }

  /** The first steps: find every URL's job. Call once. */
  start(): ImportBatchPlanUpdate {
    if (this.#started) throw new Error("Import batch plan started twice");
    this.#started = true;
    const steps = this.#progress.items.map(({ url }, index): ImportBatchStep => ({
      kind: "find-job",
      index,
      url,
    }));
    return this.#update(steps, false);
  }

  /** Records a step's outcome: the steps it unlocks, and the progress it changed. */
  settle(settled: SettledImportBatchStep): ImportBatchPlanUpdate {
    if (!this.#outstanding.delete(settled.step)) {
      throw new Error(`Import batch plan is not running step ${settled.step.kind}`);
    }
    if (isJobFound(settled)) return this.#jobFound(settled.step, settled.result);
    if (isJobStructured(settled)) return this.#jobStructured(settled.step, settled.result);
    return this.#update([], false);
  }

  /** The progress of a batch a defect stopped: failed, with its items as reported so far. */
  stop(): ImportBatch {
    this.#progress = { ...this.#progress, status: "failed" };
    return this.#progress;
  }

  #jobFound({ index }: FindJobStep, result: Result.Result<string, FindJobError>) {
    if (Result.isFailure(result)) {
      this.#setItems([index], {
        status: "failed",
        error: importFailureMessages[result.failure._tag],
      });
      return this.#update([], true);
    }
    const jobId = result.success;
    const job = this.#jobs.get(jobId);
    if (job) {
      job.indexes.push(index);
      if (!job.outcome) return this.#update([], false);
      this.#setItems([index], job.outcome);
      return this.#update([], true);
    }
    this.#jobs.set(jobId, { indexes: [index] });
    return this.#update(
      [
        { kind: "structure-job", jobId },
        ...jobClassifierIds.map((classifier): ImportBatchStep => ({
          kind: "classify-job",
          jobId,
          classifier,
        })),
      ],
      false,
    );
  }

  #jobStructured({ jobId }: StructureJobStep, result: Result.Result<void, StructureJobError>) {
    const job = this.#jobs.get(jobId);
    if (!job) throw new Error(`Import batch plan is not preparing job ${jobId}`);
    job.outcome = Result.isSuccess(result)
      ? { status: "ready", jobId }
      : { status: "failed", error: importFailureMessages[result.failure._tag] };
    this.#setItems(job.indexes, job.outcome);
    return this.#update(Result.isSuccess(result) ? [{ kind: "match-job", jobId }] : [], true);
  }

  #setItems(indexes: readonly number[], job: SettledItemJob) {
    const items = [...this.#progress.items];
    for (const index of indexes) {
      const item = items[index];
      if (!item) throw new Error(`Import batch has no item ${index}`);
      items[index] = { ...item, job };
    }
    this.#progress = { ...this.#progress, items };
  }

  /** Records new steps as outstanding; completes the batch once none is. */
  #update(steps: ImportBatchStep[], progressed: boolean): ImportBatchPlanUpdate {
    for (const step of steps) this.#outstanding.add(step);
    if (this.settled) {
      this.#progress = { ...this.#progress, status: "completed" };
      return { steps, progress: this.#progress };
    }
    return progressed ? { steps, progress: this.#progress } : { steps };
  }
}

function isJobFound(
  settled: SettledImportBatchStep,
): settled is Extract<SettledImportBatchStep, { step: FindJobStep }> {
  return settled.step.kind === "find-job";
}

function isJobStructured(
  settled: SettledImportBatchStep,
): settled is Extract<SettledImportBatchStep, { step: StructureJobStep }> {
  return settled.step.kind === "structure-job";
}
