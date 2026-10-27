/**
 * Backend-wide server-to-server HTTP API. POST paths identify the owning service and operation;
 * user IDs are supplied by trusted callers, not authenticated here. Services own input validation;
 * their InvalidInputErrors return 400.
 * Run with `bun run serve`; API_PORT defaults to 47382.
 *
 * @packageDocumentation
 */
import * as restate from "@restatedev/restate-sdk-clients";
import { EffectDrizzleQueryError } from "drizzle-orm/effect-core";
import { Cause, Effect, Exit } from "effect";
import { isSqlError } from "effect/sql/SqlError";
import { z } from "zod";

import { InvalidInputError, NotFoundError, parseInput } from "#lib/errors";
import { decodeTerminalErrorMetadata, type RestateIngressError } from "#lib/restate-effect";
import { settings } from "#lib/settings";
import {
  type DatabaseError,
  databaseFailureSchema,
  isRetryableDatabaseError,
} from "#packages/db/effect-database";
import {
  HandjobStore,
  getJob,
  getMatch,
  listJobEntries,
  setJobSeen,
  setJobStage,
  setJobStarred,
  setJobHidden,
  setJobNote,
  createLabel,
  listLabels,
  setJobLabel,
} from "#packages/handjob";
import {
  JobProcessingStore,
  getJobPreparation,
  jobImports,
  jobUrlPreparation,
  listLatestJobs,
  userJobMatching,
} from "#packages/job-processing";
import {
  getJobPreparationInputSchema,
  getPrepareJobResultInputSchema,
  importUrlsInputSchema,
  listImportsInputSchema,
  matchJobInputSchema,
  prepareJobInputSchema,
  type MatchJobOutput,
  type PrepareJobOutput,
  type PrepareJobResult,
} from "#packages/job-processing/schema";
import {
  ProfileStore,
  deleteResume,
  getProfile,
  getResume,
  listResumes,
  profileService,
  updateProfile,
} from "#packages/profile";

const ingress = restate.connect({ url: settings.restateIngressUrl.href });

const profile = profileService.ingressClient(ingress);
const matching = userJobMatching.ingressClient(ingress);

/**
 * Body of an idempotent operation: its input and the caller's request ID, reused across retries of
 * one logical request as the Restate idempotency key. The handler validates `input`.
 */
const idempotentRequestSchema = z.object({
  requestId: z.string().regex(/\S/),
  input: z.unknown(),
});

/** Existing ingress HTTP policy, also used for asynchronous send submission failures. */
function restateFailureResponse(status: number): Response {
  if (status === 400) {
    return Response.json({ error: "Invalid operation input" }, { status: 400 });
  }
  if (status === 404) {
    return Response.json({ error: "Not found" }, { status: 404 });
  }
  if (status === 409) {
    return Response.json({ error: "Resume already exists" }, { status: 409 });
  }
  if (status === 500) {
    return Response.json({ error: "Internal server error" }, { status: 500 });
  }
  return Response.json({ error: "Restate request failed" }, { status: 502 });
}

/** Translates expected ingress failures before the Promise-only HTTP edge. */
function ingressFailureResponse(error: RestateIngressError) {
  return Effect.sync(() => restateFailureResponse(error.status));
}

/** Passes a request body to a service function or Restate handler, which validates its own input. */
function serviceInput<T>(body: unknown): T {
  // SAFETY: service functions and Restate handlers parse their input before use.
  return body as T;
}

/** Body of Restate's output of a completed invocation that failed. */
const restateFailureBodySchema = z.object({
  message: z.string().min(1),
  metadata: z.record(z.string(), z.string()).optional(),
});

/** Output of `JobUrlPreparation/prepareJob`. */
const prepareJobHandlerOutputSchema = z.object({ jobId: z.string() });

/**
 * The result of the `JobUrlPreparation/prepareJob` invocation started with this idempotency key,
 * as Restate retains it; undefined when Restate knows no such invocation.
 */
async function readPrepareJobResult(requestId: string): Promise<PrepareJobResult | undefined> {
  const { name } = jobUrlPreparation.definition;
  const path = `restate/invocation/${name}/prepareJob/${encodeURIComponent(requestId)}/output`;
  const response = await fetch(new URL(path, settings.restateIngressUrl));
  // 470: the invocation has not completed yet.
  if (response.status === 470) return { status: "pending" };
  if (response.status === 404) return undefined;
  // 500: the invocation completed with a failure.
  if (response.status === 500) {
    const { message, metadata } = restateFailureBodySchema.parse(await response.json());
    return {
      status: "failed",
      error: decodeTerminalErrorMetadata(metadata, databaseFailureSchema)
        ? "Job preparation failed"
        : message,
    };
  }
  if (!response.ok) throw new Error(`Restate output request failed with ${response.status}`);
  return {
    status: "ready",
    jobId: prepareJobHandlerOutputSchema.parse(await response.json()).jobId,
  };
}

/** Scoped HTTP listener; its request Effects share the process database capability. */
export const apiServer = Effect.gen(function* () {
  const services = yield* Effect.context<HandjobStore | JobProcessingStore | ProfileStore>();
  const runExit = Effect.runPromiseExitWith(services);
  // Bun owns the Promise boundary; preserve typed failures for its generic HTTP translation.
  const runPromise = async <A, E>(
    operation: Effect.Effect<A, E, HandjobStore | JobProcessingStore | ProfileStore>,
  ): Promise<A> => {
    const exit = await runExit(operation);
    if (Exit.isSuccess(exit)) return exit.value;
    const failed = exit.cause.reasons.find(Cause.isFailReason);
    if (failed && !Cause.hasDies(exit.cause) && !Cause.hasInterrupts(exit.cause))
      throw failed.error;
    throw new Error("Backend API operation failed");
  };
  const runLabelRequest = <A>(
    operation: Effect.Effect<A, InvalidInputError | NotFoundError | DatabaseError, HandjobStore>,
    status = 200,
  ) =>
    runPromise(
      operation.pipe(
        Effect.match({
          onSuccess: (saved) => Response.json(saved, { status }),
          onFailure: (error) => {
            if (error instanceof InvalidInputError)
              return Response.json({ error: "Invalid operation input" }, { status: 400 });
            if (error instanceof NotFoundError)
              return Response.json({ error: "Not found" }, { status: 404 });
            return Response.json(
              { error: "Label storage unavailable" },
              { status: isRetryableDatabaseError(error) ? 503 : 500 },
            );
          },
        }),
      ),
    );
  yield* Effect.acquireRelease(
    Effect.sync(() =>
      Bun.serve({
        port: settings.apiPort,
        routes: {
          "/profile/createResume": {
            POST: async (req) => {
              const { requestId, input } = parseInput(idempotentRequestSchema, await req.json());
              return runPromise(
                profile
                  .createResume(
                    serviceInput(input),
                    restate.rpc.opts({ idempotencyKey: requestId }),
                  )
                  .pipe(
                    Effect.map((created) => Response.json(created, { status: 202 })),
                    Effect.catchTags({
                      ResumeAlreadyExists: () =>
                        Effect.sync(() =>
                          Response.json({ error: "Resume already exists" }, { status: 409 }),
                        ),
                      RestateIngressError: ingressFailureResponse,
                    }),
                  ),
              );
            },
          },
          "/job-processing/listLatestJobs": {
            POST: async () => Response.json(await runPromise(listLatestJobs())),
          },
          "/job-processing/importUrls": {
            POST: async (req) => {
              const { userId, ...input } = parseInput(importUrlsInputSchema, await req.json());
              const imports = jobImports.ingressClient(ingress, userId);
              return runPromise(
                imports.importUrls(input).pipe(
                  Effect.map((receipt) => Response.json(receipt, { status: 202 })),
                  Effect.catchTag("RestateIngressError", ingressFailureResponse),
                ),
              );
            },
          },
          "/job-processing/listImports": {
            POST: async (req) => {
              const { userId } = parseInput(listImportsInputSchema, await req.json());
              return runPromise(
                jobImports
                  .ingressClient(ingress, userId)
                  .listImports()
                  .pipe(
                    Effect.map((batches) => Response.json(batches)),
                    Effect.catchTag("RestateIngressError", ingressFailureResponse),
                  ),
              );
            },
          },
          "/job-processing/matchJob": {
            POST: async (req) => {
              const input = parseInput(matchJobInputSchema, await req.json());
              return runPromise(
                matching.start(input).pipe(
                  Effect.map(() => Response.json({} satisfies MatchJobOutput, { status: 202 })),
                  Effect.catchTags({
                    MatchingResumeNotFound: () =>
                      Effect.sync(() =>
                        Response.json({ error: "Resume not found" }, { status: 404 }),
                      ),
                    MatchingResumeNotReady: () =>
                      Effect.sync(() =>
                        Response.json(
                          { error: "Resume is not ready for matching" },
                          { status: 412 },
                        ),
                      ),
                    JobNotPrepared: () =>
                      Effect.sync(() =>
                        Response.json(
                          { error: "Job is not prepared for matching" },
                          { status: 412 },
                        ),
                      ),
                    RestateIngressError: ingressFailureResponse,
                  }),
                ),
              );
            },
          },
          "/job-processing/prepareJob": {
            POST: async (req) => {
              const { requestId, input } = parseInput(idempotentRequestSchema, await req.json());
              await ingress
                .serviceSendClient(jobUrlPreparation.definition)
                .prepareJob(
                  parseInput(prepareJobInputSchema, input),
                  restate.rpc.sendOpts({ idempotencyKey: requestId }),
                );
              return Response.json({} satisfies PrepareJobOutput, { status: 202 });
            },
          },
          "/job-processing/getPrepareJobResult": {
            POST: async (req) => {
              const { requestId } = parseInput(getPrepareJobResultInputSchema, await req.json());
              const result = await readPrepareJobResult(requestId);
              return result
                ? Response.json(result)
                : Response.json({ error: "Preparation request not found" }, { status: 404 });
            },
          },
          "/job-processing/getJobPreparation": {
            POST: async (req) => {
              const { jobId } = parseInput(getJobPreparationInputSchema, await req.json());
              const preparation = await runPromise(getJobPreparation(jobId));
              return preparation
                ? Response.json(preparation)
                : Response.json({ error: "Job not found" }, { status: 404 });
            },
          },
          "/handjob/listLabels": {
            POST: async (req) => runLabelRequest(listLabels(serviceInput(await req.json()))),
          },
          "/handjob/createLabel": {
            POST: async (req) => runLabelRequest(createLabel(serviceInput(await req.json())), 201),
          },
          "/handjob/getJob": {
            POST: async (req) =>
              Response.json(await runPromise(getJob(serviceInput(await req.json())))),
          },
          "/handjob/setJobLabel": {
            POST: async (req) => runLabelRequest(setJobLabel(serviceInput(await req.json()))),
          },
          "/handjob/setJobSeen": {
            POST: async (req) =>
              Response.json(await runPromise(setJobSeen(serviceInput(await req.json())))),
          },
          "/handjob/setJobStage": {
            POST: async (req) =>
              Response.json(await runPromise(setJobStage(serviceInput(await req.json())))),
          },
          "/handjob/setJobStarred": {
            POST: async (req) =>
              Response.json(await runPromise(setJobStarred(serviceInput(await req.json())))),
          },
          "/handjob/setJobHidden": {
            POST: async (req) =>
              Response.json(await runPromise(setJobHidden(serviceInput(await req.json())))),
          },
          "/handjob/setJobNote": {
            POST: async (req) =>
              Response.json(await runPromise(setJobNote(serviceInput(await req.json())))),
          },
          "/handjob/getMatch": {
            POST: async (req) => {
              const match = await runPromise(getMatch(serviceInput(await req.json())));
              return Response.json(match);
            },
          },
          "/handjob/listJobEntries": {
            POST: async (req) => {
              return Response.json(
                await runPromise(listJobEntries(serviceInput(await req.json()))),
              );
            },
          },
          "/profile/getProfile": {
            POST: async (req) =>
              Response.json(await runPromise(getProfile(serviceInput(await req.json())))),
          },
          "/profile/updateProfile": {
            POST: async (req) =>
              Response.json(await runPromise(updateProfile(serviceInput(await req.json())))),
          },
          "/profile/getResume": {
            POST: async (req) => {
              const resume = await runPromise(getResume(serviceInput(await req.json())));
              return resume
                ? Response.json(resume)
                : Response.json({ error: "Resume not found" }, { status: 404 });
            },
          },
          "/profile/listResumes": {
            POST: async (req) => {
              return Response.json(await runPromise(listResumes(serviceInput(await req.json()))));
            },
          },
          "/profile/deleteResume": {
            POST: async (req) => {
              const deleted = await runPromise(deleteResume(serviceInput(await req.json())));
              return deleted
                ? Response.json(deleted)
                : Response.json({ error: "Resume not found" }, { status: 404 });
            },
          },
        },
        fetch() {
          return Response.json({ error: "Not found" }, { status: 404 });
        },
        error(error) {
          if (isSqlError(error) || error instanceof EffectDrizzleQueryError) {
            return Response.json(
              { error: "Internal server error" },
              { status: isRetryableDatabaseError(error) ? 503 : 500 },
            );
          }
          if (error instanceof NotFoundError) {
            return Response.json({ error: error.message }, { status: 404 });
          }
          if (error instanceof SyntaxError) {
            return Response.json({ error: "Invalid JSON" }, { status: 400 });
          }
          if (error instanceof InvalidInputError) {
            return Response.json({ error: "Invalid operation input" }, { status: 400 });
          }
          if (error instanceof restate.HttpCallError) {
            return restateFailureResponse(error.status);
          }
          // Do not log request bodies or upstream errors: they may contain resumes or user metadata.
          console.error("Backend API request failed", { errorType: error.name });
          return Response.json({ error: "Internal server error" }, { status: 500 });
        },
      }),
    ),
    (server) => Effect.promise(() => server.stop(true)),
  );
  return yield* Effect.never;
});
