import * as restate from "@restatedev/restate-sdk";

import { matchJobInputSchema } from "../schema";
import { isExpectedStepFailure, runImportStep } from "./import-step";
import { jobMatching } from "./step-services";
import { isJobStructured, listReadyResumeIds, matchClassifierIds } from "./store";

/**
 * Matches one prepared job against a user's resumes on request: the match and every match
 * classifier result, computing only absent ones, as an import batch does.
 */
export const userJobMatching = restate.service({
  name: "UserJobMatching",
  handlers: {
    /**
     * Matches the job against each ready, non-deleted resume the user has when the call starts,
     * and returns once every result is stored. Fails with a TerminalError (412) when the job is
     * not stored with its structured job, and with a TerminalError (422) carrying the first safe
     * failure message when any result could not be computed; stored results are kept.
     */
    matchJob: restate.handlers.handler(
      { input: restate.serde.schema(matchJobInputSchema) },
      async (ctx: restate.Context, { userId, jobId }): Promise<void> => {
        if (!(await runImportStep(ctx, "is-job-structured", isJobStructured(jobId)))) {
          throw new restate.TerminalError("Job is not prepared for matching", { errorCode: 412 });
        }
        const resumeIds = await runImportStep(
          ctx,
          "list-ready-resumes",
          listReadyResumeIds(userId),
        );
        const matching = ctx.serviceClient(jobMatching);
        const steps = resumeIds.flatMap((resumeId) => [
          matching.matchResume({ resumeId, jobId }),
          ...matchClassifierIds.map((classifier) =>
            matching.classifyResumeJob({ resumeId, jobId, classifier }),
          ),
        ]);
        const settled = await restate.RestatePromise.allSettled(steps);
        const failures = settled.flatMap((step) =>
          step.status === "rejected" ? [step.reason] : [],
        );
        // Defects and cancellation are not matching failures.
        const unexpected = failures.find((failure) => !isExpectedStepFailure(failure));
        if (unexpected !== undefined) throw unexpected;
        const [first] = failures;
        if (first instanceof restate.TerminalError) {
          throw new restate.TerminalError(
            `${failures.length} of ${steps.length} matching results could not be computed: ${first.message}`,
            { errorCode: 422 },
          );
        }
      },
    ),
  },
});
