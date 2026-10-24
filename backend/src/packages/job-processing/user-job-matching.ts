import * as restate from "@restatedev/restate-sdk";
import { Effect, Result, Schema } from "effect";

import { settleAll, typedHandler, typedService } from "#lib/restate-effect";

import { JobNotPrepared, MatchingIncomplete, jobStoreErrorSchema } from "./lib/errors";
import { runImportStep } from "./lib/import-step";
import { jobMatching } from "./lib/step-services";
import { isJobStructured, listReadyResumeIds, matchClassifierIds } from "./lib/store";
import { matchJobInputSchema } from "./schema";

/** Expected failures of `UserJobMatching/start`. */
const startErrorSchema = Schema.Union([JobNotPrepared, ...jobStoreErrorSchema.members]);

/** Expected failures of `UserJobMatching/matchJob`. */
const matchJobErrorSchema = Schema.Union([...startErrorSchema.members, MatchingIncomplete]);

/** Fails with {@link JobNotPrepared} unless the job is stored with its structured job. */
const ensureJobPrepared = Effect.fn("UserJobMatching.ensureJobPrepared")(function* (
  ctx: restate.Context,
  jobId: string,
) {
  const prepared = yield* runImportStep(
    ctx,
    "is-job-structured",
    isJobStructured(jobId),
    jobStoreErrorSchema,
  );
  if (!prepared) return yield* new JobNotPrepared({ jobId });
});

/**
 * Matches one prepared job against a user's resumes on request: the match and every match
 * classifier result, computing only absent ones, as an import batch does.
 */
export const userJobMatching = typedService("UserJobMatching", {
  /**
   * Starts `matchJob` and returns without waiting; fails with {@link JobNotPrepared} when the job
   * is not stored with its structured job.
   */
  start: typedHandler(
    { input: matchJobInputSchema, failure: startErrorSchema },
    function* (ctx, input) {
      yield* ensureJobPrepared(ctx, input.jobId);
      ctx.serviceSendClient(userJobMatching.definition).matchJob(input);
    },
  ),
  /**
   * Matches the job against each ready, non-deleted resume the user has when the call starts,
   * and returns once every result is stored. Fails with {@link JobNotPrepared} when the job is
   * not stored with its structured job, and with {@link MatchingIncomplete} when any result
   * could not be computed; stored results are kept.
   */
  matchJob: typedHandler(
    { input: matchJobInputSchema, failure: matchJobErrorSchema },
    function* (ctx, { userId, jobId }) {
      yield* ensureJobPrepared(ctx, jobId);
      const resumeIds = yield* runImportStep(
        ctx,
        "list-ready-resumes",
        listReadyResumeIds(userId),
        jobStoreErrorSchema,
      );
      const matching = jobMatching.client(ctx);
      const results = yield* settleAll(
        resumeIds.flatMap((resumeId) => [
          matching.matchResume({ resumeId, jobId }),
          ...matchClassifierIds.map((classifier) =>
            matching.classifyResumeJob({ resumeId, jobId, classifier }),
          ),
        ]),
      );
      const errors = results.filter(Result.isFailure).map((result) => result.failure);
      if (errors.length > 0) {
        yield* new MatchingIncomplete({
          failed: errors.length,
          total: results.length,
          errors,
        });
      }
    },
  ),
});
