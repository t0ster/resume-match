/**
 * Job processing: from a crawled job to matches of users' candidates against it, stored on their
 * candidate jobs in the database.
 *
 * Runs on Restate. On `job-crawled`, {@link jobProcessing} extracts the job's structured job when
 * missing, then starts matching it against the crawling user's candidates that have no candidate
 * job for it yet. `JobProcessing/<jobId>/matchJob` starts one match on request. Each match runs in
 * {@link jobMatching}, which waits for the candidate's structured candidate and the job's
 * structured job, then matches in the background.
 *
 * @packageDocumentation
 */
import * as restate from "@restatedev/restate-sdk";

import type { EventSubscriptions } from "#packages/eventbus";
import { matchCandidateToJob } from "#packages/matching-core";
import { extractStructuredJob } from "#packages/structured-job";

import {
  completeMatching,
  findMatch,
  listCandidateIdsToMatch,
  listJobs as listStoredJobs,
  readJobToExtract,
  readMatchInputs,
  saveStructuredJob,
  startMatching,
} from "./lib/store";
import {
  type Match,
  type GetMatchInput,
  getMatchInputSchema,
  type JobSummary,
  type MatchJobOutput,
  matchJobInputSchema,
} from "./schema";

export type { Match, GetMatchInput, JobSummary, MatchJobInput, MatchJobOutput } from "./schema";

/** Wait between reads while the structured candidate or structured job does not exist yet. */
const inputPollInterval = { seconds: 30 };

/** Structured job extraction (LLM call) retries before processing of the job fails. */
const extractionRetryPolicy = { maxRetryAttempts: 3, initialRetryInterval: { seconds: 10 } };

/** Input of `JobMatching/run`; sent only by {@link jobProcessing}. */
interface JobMatchingInput {
  candidateId: string;
  jobId: string;
}

/**
 * Background matching of one candidate job, keyed by `<candidateId>|<jobId>` so its runs queue in
 * order. Polls every 30 seconds, without limit, until the candidate is ready and the job has a
 * structured job; extracting either is not its job. Stops without matching when the candidate is
 * deleted or the candidate job is removed. Durations are resolved as of the month the match runs.
 */
export const jobMatching = restate.object({
  name: "JobMatching",
  handlers: {
    run: async (ctx: restate.ObjectContext, input: JobMatchingInput): Promise<void> => {
      const { candidateId, jobId } = input;

      // 1. Wait for the structured candidate and structured job.
      let inputs = await ctx.run("read-match-inputs", () => readMatchInputs(candidateId, jobId));
      while (inputs.status === "waiting") {
        await ctx.sleep(inputPollInterval, "wait-for-match-inputs");
        inputs = await ctx.run("read-match-inputs", () => readMatchInputs(candidateId, jobId));
      }
      if (inputs.status === "gone") return;
      const { candidate, job } = inputs;

      // 2. Match (LLM call) as of the current month.
      const asOf = (await ctx.date.toJSON()).slice(0, 7);
      const criterionAssessments = await ctx.run("match-candidate-to-job", () =>
        matchCandidateToJob(candidate, job, asOf),
      );

      // 3. Store the criterion assessments; the match becomes ready.
      await ctx.run("complete-matching", () =>
        completeMatching(candidateId, jobId, criterionAssessments, asOf),
      );
    },
  },
});

/** Input of `JobProcessing/<jobId>/process`: the user whose crawler crawled the job. */
interface JobProcessingInput {
  userId: string;
}

/** Input of `JobProcessing/<jobId>/matchJob`: one of the user's candidates. */
const matchCandidateInputSchema = matchJobInputSchema.omit({ jobId: true });

/**
 * Marks the match of the user's candidate and the job processing, then starts {@link jobMatching}
 * without waiting. Returns false when the candidate is absent, deleted or not owned by the user,
 * or the job is absent.
 */
async function startJobMatching(
  ctx: restate.Context,
  userId: string,
  candidateId: string,
  jobId: string,
): Promise<boolean> {
  const started = await ctx.run("start-matching", () => startMatching(userId, candidateId, jobId));
  if (started) {
    ctx.objectSendClient(jobMatching, `${candidateId}|${jobId}`).run({ candidateId, jobId });
  }
  return started;
}

/** Processing of one job, keyed by job ID; processing runs for the same job queue in order. */
export const jobProcessing = restate.object({
  name: "JobProcessing",
  handlers: {
    /**
     * Processes a crawled job: extracts its structured job unless one exists for the current job
     * Markdown, then starts matching against the user's candidates that are not deleted and have
     * no candidate job for it yet. Rejects terminally when extraction fails
     * {@link extractionRetryPolicy} attempts; no match starts then.
     */
    process: restate.handlers.object.exclusive(
      async (ctx: restate.ObjectContext, { userId }: JobProcessingInput): Promise<void> => {
        const jobId = ctx.key;

        // 1. Extract the structured job (LLM call) when missing.
        const job = await ctx.run("read-job-to-extract", () => readJobToExtract(jobId));
        if (job.status === "gone") return;
        if (job.status === "unstructured") {
          const structured = await ctx.run(
            "extract-structured-job",
            () => extractStructuredJob(job.markdown),
            extractionRetryPolicy,
          );
          await ctx.run("save-structured-job", () =>
            saveStructuredJob(jobId, job.markdown, structured),
          );
        }

        // 2. Start matching the user's candidates without a candidate job for it.
        const candidateIds = await ctx.run("list-candidates-to-match", () =>
          listCandidateIdsToMatch(userId, jobId),
        );
        for (const candidateId of candidateIds) {
          await startJobMatching(ctx, userId, candidateId, jobId);
        }
      },
    ),
    /**
     * Starts matching one of the user's candidates against the job: marks their match processing,
     * creating it untriaged when missing and keeping its triage state and previous matches
     * otherwise, then starts {@link jobMatching} and returns without waiting. Runs alongside
     * `process`. Rejects a candidate that is absent, deleted or not owned by the user, or an absent
     * job, with 404.
     */
    matchJob: restate.handlers.object.shared(
      { input: restate.serde.schema(matchCandidateInputSchema) },
      async (
        ctx: restate.ObjectSharedContext,
        { userId, candidateId },
      ): Promise<MatchJobOutput> => {
        const jobId = ctx.key;
        if (!(await startJobMatching(ctx, userId, candidateId, jobId))) {
          throw new restate.TerminalError(`Candidate ${candidateId} or job ${jobId} not found`, {
            errorCode: 404,
          });
        }
        return { candidateId, jobId };
      },
    ),
  },
});

/** Processes every crawled job for the crawling user. */
export const jobProcessingEventSubscriptions: EventSubscriptions = {
  "job-crawled": [
    (ctx, { jobId, userId }) => ctx.objectSendClient(jobProcessing, jobId).process({ userId }),
  ],
};

/**
 * Temporary, for debugging (the `/dev-handjob` job picker): the 100 latest stored jobs, newest
 * posting first.
 */
export async function listJobs(): Promise<JobSummary[]> {
  return listStoredJobs();
}

/**
 * The match of one of the user's candidates against a job; undefined when the candidate is
 * absent, deleted or not owned by the user, or the job was never matched. Parses input before
 * querying; invalid input rejects with a ZodError.
 */
export async function getMatch(input: GetMatchInput): Promise<Match | undefined> {
  const { userId, candidateId, jobId } = getMatchInputSchema.parse(input);
  return findMatch(userId, candidateId, jobId);
}
