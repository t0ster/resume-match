/**
 * Matching of a user's candidates against jobs, stored on their candidate jobs in the database.
 *
 * Matching runs on Restate: {@link handjobService} marks the match processing and returns;
 * {@link jobMatching} waits for the candidate's structured candidate and the job's structured job,
 * then matches in the background. Journals are dropped on completion so Restate does not keep
 * resumes.
 *
 * @packageDocumentation
 */
import * as restate from "@restatedev/restate-sdk";

import { matchCandidateToJob } from "#packages/matching-core";

import {
  completeMatching,
  findMatch,
  listJobs as listStoredJobs,
  readMatchInputs,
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

/** Restate keeps no journal after completion: step results hold resumes. */
const journalRetention = { seconds: 0 };

/** Wait between reads while the structured candidate or structured job does not exist yet. */
const inputPollInterval = { seconds: 30 };

/** Input of `JobMatching/run`; sent only by `Handjob/matchJob`. */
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
  options: { journalRetention },
});

export const handjobService = restate.service({
  name: "Handjob",
  handlers: {
    /**
     * Starts matching one of the user's candidates against a stored job: marks their match
     * processing, creating it untriaged when missing and keeping its triage state and previous
     * matches otherwise, then starts {@link jobMatching} and returns without waiting. Rejects a
     * candidate that is absent, deleted or not owned by the user, or an absent job, with 404.
     */
    matchJob: restate.handlers.handler(
      { input: restate.serde.schema(matchJobInputSchema) },
      async (ctx: restate.Context, input): Promise<MatchJobOutput> => {
        const { userId, candidateId, jobId } = input;
        const started = await ctx.run("start-matching", () =>
          startMatching(userId, candidateId, jobId),
        );
        if (!started) {
          throw new restate.TerminalError(`Candidate ${candidateId} or job ${jobId} not found`, {
            errorCode: 404,
          });
        }
        ctx.objectSendClient(jobMatching, `${candidateId}|${jobId}`).run({ candidateId, jobId });
        return { candidateId, jobId };
      },
    ),
  },
  options: { journalRetention },
});

/** Every stored job, newest posting first. */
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
