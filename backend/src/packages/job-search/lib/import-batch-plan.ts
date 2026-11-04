/**
 * The import pipeline of one batch as a plan, without Restate: which steps run once others settle,
 * and the progress their outcomes produce. `JobImportBatch` runs each step the plan returns and
 * hands back each settled outcome, in any order.
 */
import { Result } from "effect";

import type { FindJobError } from "#packages/job-catalog/restate";
import type { JobId } from "#packages/structured-job/schema";

import type { ImportBatch } from "../schema";

/** Safe progress messages by failure tag; error contents are never shown. */
const importFailureMessages = {
  UnsupportedJobSite: "Unsupported job site",
  NotAJobPageUrl: "Not a job page URL",
  JobPageNotFound: "Job page not found",
  JobPageUnavailable: "Job page could not be fetched",
  JobPageRequestRejected: "Job page request was rejected",
  JobPageUnreadable: "Job page could not be read",
  JobConversionFailed: "Job posting could not be converted",
} as const satisfies Record<FindJobError["_tag"], string>;

/** Finds or fetches the job at one item's URL. */
type FindJobStep = { kind: "find-job"; index: number; url: URL };
/** Saves a job to the user's job list and, once analyzed, starts matching it. */
type MatchJobStep = { kind: "match-job"; jobId: JobId };

/** One step of the plan; each runs once, and each object is the identity of its run. */
export type ImportBatchStep = FindJobStep | MatchJobStep;

/** A step's outcome. Saving never fails, and matching outcomes are not reported, so it carries none. */
export type SettledImportBatchStep =
  | { step: FindJobStep; result: Result.Result<JobId, FindJobError> }
  | { step: MatchJobStep };

/** Steps to run next, and the batch's progress when it changed. */
export interface ImportBatchPlanUpdate {
  steps: ImportBatchStep[];
  progress?: ImportBatch;
}

/** A settled item's job: imported, or failed with a safe message. */
type SettledItemJob = Exclude<ImportBatch["items"][number]["job"], { status: "pending" }>;

/** A job within a batch: the items it serves, and whether it was saved to the job list. */
interface BatchJob {
  indexes: number[];
  saved: boolean;
}

/**
 * Finds or fetches each URL's job and saves it to the user's job list once, however many URLs
 * lead to it. An item is ready (imported) once its job is saved; failed when finding the job
 * failed. The batch completes once every step settled.
 */
export class ImportBatchPlan {
  #progress: ImportBatch;
  readonly #jobs = new Map<JobId, BatchJob>();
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
    if ("result" in settled) return this.#jobFound(settled.step, settled.result);
    return this.#jobSaved(settled.step);
  }

  /** The progress of a batch a defect stopped: failed, with its items as reported so far. */
  stop(): ImportBatch {
    this.#progress = { ...this.#progress, status: "failed" };
    return this.#progress;
  }

  #jobFound({ index }: FindJobStep, result: Result.Result<JobId, FindJobError>) {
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
      if (!job.saved) return this.#update([], false);
      this.#setItems([index], { status: "ready", jobId });
      return this.#update([], true);
    }
    this.#jobs.set(jobId, { indexes: [index], saved: false });
    return this.#update([{ kind: "match-job", jobId }], false);
  }

  #jobSaved({ jobId }: MatchJobStep) {
    const job = this.#jobs.get(jobId);
    if (!job) throw new Error(`Import batch plan is not saving job ${jobId}`);
    job.saved = true;
    this.#setItems(job.indexes, { status: "ready", jobId });
    return this.#update([], true);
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
