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
import { Cause, Effect, Exit, Schema } from "effect";
import { isSqlError } from "effect/sql/SqlError";

import { settings } from "#lib/config";
import { InvalidInputError, NotFoundError, parseInputEffect } from "#lib/errors";
import { decodeTerminalErrorMetadata, type RestateIngressError } from "#lib/restate-effect";
import {
  type DatabaseError,
  databaseFailureSchema,
  isRetryableDatabaseError,
} from "#packages/db/effect-database";
import {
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
const idempotentRequestSchema = Schema.Struct({
  requestId: Schema.String.check(Schema.isPattern(/\S/)),
  input: Schema.Unknown,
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
const restateFailureBodySchema = Schema.Struct({
  message: Schema.String.check(Schema.isMinLength(1)),
  metadata: Schema.optionalKey(Schema.Record(Schema.String, Schema.String)),
});

/** Output of `JobUrlPreparation/prepareJob`. */
const prepareJobHandlerOutputSchema = Schema.Struct({ jobId: Schema.String });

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
    const { message, metadata } = Schema.decodeUnknownSync(restateFailureBodySchema)(
      await response.json(),
    );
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
    jobId: Schema.decodeUnknownSync(prepareJobHandlerOutputSchema)(await response.json()).jobId,
  };
}

/** Capture each route's inferred startup dependencies before Bun owns the Promise boundary. */
const apiRoute = Effect.fnUntraced(function* <E, R>(
  handler: (req: Request) => Effect.Effect<Response, E, R>,
) {
  const services = yield* Effect.context<R>();
  const runExit = Effect.runPromiseExitWith(services);
  return async (req: Request): Promise<Response> => {
    const exit = await runExit(handler(req));
    if (Exit.isSuccess(exit)) return exit.value;
    const failed = exit.cause.reasons.find(Cause.isFailReason);
    if (failed && !Cause.hasDies(exit.cause) && !Cause.hasInterrupts(exit.cause))
      throw failed.error;
    throw new Error("Backend API operation failed");
  };
});

// Keep native edge errors intact for Bun's existing HTTP translation.
function requestJson(req: Request) {
  return Effect.tryPromise({ try: () => req.json(), catch: (error) => error });
}

function labelResponse<A, R>(
  operation: Effect.Effect<A, InvalidInputError | NotFoundError | DatabaseError, R>,
  status = 200,
) {
  return operation.pipe(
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
  );
}

/** Scoped HTTP listener; routes capture their process-owned capabilities at startup. */
export const apiServer = Effect.gen(function* () {
  const routes = {
    "/profile/createResume": {
      POST: yield* apiRoute(
        Effect.fnUntraced(function* (req) {
          const { requestId, input } = yield* parseInputEffect(
            idempotentRequestSchema,
            yield* requestJson(req),
          );
          return yield* profile
            .createResume(serviceInput(input), restate.rpc.opts({ idempotencyKey: requestId }))
            .pipe(
              Effect.map((created) => Response.json(created, { status: 202 })),
              Effect.catchTags({
                ResumeAlreadyExists: () =>
                  Effect.sync(() =>
                    Response.json({ error: "Resume already exists" }, { status: 409 }),
                  ),
                RestateIngressError: ingressFailureResponse,
              }),
            );
        }),
      ),
    },
    "/job-processing/listLatestJobs": {
      POST: yield* apiRoute(() => listLatestJobs().pipe(Effect.map((jobs) => Response.json(jobs)))),
    },
    "/job-processing/importUrls": {
      POST: yield* apiRoute(
        Effect.fnUntraced(function* (req) {
          const { userId, ...input } = yield* parseInputEffect(
            importUrlsInputSchema,
            yield* requestJson(req),
          );
          const imports = jobImports.ingressClient(ingress, userId);
          return yield* imports.importUrls(input).pipe(
            Effect.map((receipt) => Response.json(receipt, { status: 202 })),
            Effect.catchTag("RestateIngressError", ingressFailureResponse),
          );
        }),
      ),
    },
    "/job-processing/listImports": {
      POST: yield* apiRoute(
        Effect.fnUntraced(function* (req) {
          const { userId } = yield* parseInputEffect(
            listImportsInputSchema,
            yield* requestJson(req),
          );
          return yield* jobImports
            .ingressClient(ingress, userId)
            // shortcut: no-input handlers reject the ingress client's default JSON content type, so
            // this call sends none; give typed clients each handler's input serde (a Restate
            // contract) once another no-input handler is called through ingress.
            // See https://github.com/t0ster/resume-match/discussions/17
            .listImports(restate.rpc.opts({ input: restate.serde.empty }))
            .pipe(
              Effect.map((batches) => Response.json(batches)),
              Effect.catchTag("RestateIngressError", ingressFailureResponse),
            );
        }),
      ),
    },
    "/job-processing/matchJob": {
      POST: yield* apiRoute(
        Effect.fnUntraced(function* (req) {
          const input = yield* parseInputEffect(matchJobInputSchema, yield* requestJson(req));
          return yield* matching.start(input).pipe(
            Effect.map(() => Response.json({} satisfies MatchJobOutput, { status: 202 })),
            Effect.catchTags({
              MatchingResumeNotFound: () =>
                Effect.sync(() => Response.json({ error: "Resume not found" }, { status: 404 })),
              MatchingResumeNotReady: () =>
                Effect.sync(() =>
                  Response.json({ error: "Resume is not ready for matching" }, { status: 412 }),
                ),
              JobNotPrepared: () =>
                Effect.sync(() =>
                  Response.json({ error: "Job is not prepared for matching" }, { status: 412 }),
                ),
              RestateIngressError: ingressFailureResponse,
            }),
          );
        }),
      ),
    },
    "/job-processing/prepareJob": {
      POST: yield* apiRoute(
        Effect.fnUntraced(function* (req) {
          const { requestId, input } = yield* parseInputEffect(
            idempotentRequestSchema,
            yield* requestJson(req),
          );
          const preparation = yield* parseInputEffect(prepareJobInputSchema, input);
          yield* Effect.tryPromise({
            try: () =>
              ingress
                .serviceSendClient(jobUrlPreparation.definition)
                .prepareJob(preparation, restate.rpc.sendOpts({ idempotencyKey: requestId })),
            catch: (error) => error,
          });
          return Response.json({} satisfies PrepareJobOutput, { status: 202 });
        }),
      ),
    },
    "/job-processing/getPrepareJobResult": {
      POST: yield* apiRoute(
        Effect.fnUntraced(function* (req) {
          const { requestId } = yield* parseInputEffect(
            getPrepareJobResultInputSchema,
            yield* requestJson(req),
          );
          const result = yield* Effect.tryPromise({
            try: () => readPrepareJobResult(requestId),
            catch: (error) => error,
          });
          return result
            ? Response.json(result)
            : Response.json({ error: "Preparation request not found" }, { status: 404 });
        }),
      ),
    },
    "/job-processing/getJobPreparation": {
      POST: yield* apiRoute(
        Effect.fnUntraced(function* (req) {
          const { jobId } = yield* parseInputEffect(
            getJobPreparationInputSchema,
            yield* requestJson(req),
          );
          const preparation = yield* getJobPreparation(jobId);
          return preparation
            ? Response.json(preparation)
            : Response.json({ error: "Job not found" }, { status: 404 });
        }),
      ),
    },
    "/handjob/listLabels": {
      POST: yield* apiRoute(
        Effect.fnUntraced(function* (req) {
          return yield* labelResponse(listLabels(serviceInput(yield* requestJson(req))));
        }),
      ),
    },
    "/handjob/createLabel": {
      POST: yield* apiRoute(
        Effect.fnUntraced(function* (req) {
          return yield* labelResponse(createLabel(serviceInput(yield* requestJson(req))), 201);
        }),
      ),
    },
    "/handjob/getJob": {
      POST: yield* apiRoute(
        Effect.fnUntraced(function* (req) {
          return Response.json(yield* getJob(serviceInput(yield* requestJson(req))));
        }),
      ),
    },
    "/handjob/setJobLabel": {
      POST: yield* apiRoute(
        Effect.fnUntraced(function* (req) {
          return yield* labelResponse(setJobLabel(serviceInput(yield* requestJson(req))));
        }),
      ),
    },
    "/handjob/setJobSeen": {
      POST: yield* apiRoute(
        Effect.fnUntraced(function* (req) {
          return Response.json(yield* setJobSeen(serviceInput(yield* requestJson(req))));
        }),
      ),
    },
    "/handjob/setJobStage": {
      POST: yield* apiRoute(
        Effect.fnUntraced(function* (req) {
          return Response.json(yield* setJobStage(serviceInput(yield* requestJson(req))));
        }),
      ),
    },
    "/handjob/setJobStarred": {
      POST: yield* apiRoute(
        Effect.fnUntraced(function* (req) {
          return Response.json(yield* setJobStarred(serviceInput(yield* requestJson(req))));
        }),
      ),
    },
    "/handjob/setJobHidden": {
      POST: yield* apiRoute(
        Effect.fnUntraced(function* (req) {
          return Response.json(yield* setJobHidden(serviceInput(yield* requestJson(req))));
        }),
      ),
    },
    "/handjob/setJobNote": {
      POST: yield* apiRoute(
        Effect.fnUntraced(function* (req) {
          return Response.json(yield* setJobNote(serviceInput(yield* requestJson(req))));
        }),
      ),
    },
    "/handjob/getMatch": {
      POST: yield* apiRoute(
        Effect.fnUntraced(function* (req) {
          const match = yield* getMatch(serviceInput(yield* requestJson(req)));
          return Response.json(match);
        }),
      ),
    },
    "/handjob/listJobEntries": {
      POST: yield* apiRoute(
        Effect.fnUntraced(function* (req) {
          return Response.json(yield* listJobEntries(serviceInput(yield* requestJson(req))));
        }),
      ),
    },
    "/profile/getProfile": {
      POST: yield* apiRoute(
        Effect.fnUntraced(function* (req) {
          return Response.json(yield* getProfile(serviceInput(yield* requestJson(req))));
        }),
      ),
    },
    "/profile/updateProfile": {
      POST: yield* apiRoute(
        Effect.fnUntraced(function* (req) {
          return Response.json(yield* updateProfile(serviceInput(yield* requestJson(req))));
        }),
      ),
    },
    "/profile/getResume": {
      POST: yield* apiRoute(
        Effect.fnUntraced(function* (req) {
          const resume = yield* getResume(serviceInput(yield* requestJson(req)));
          return resume
            ? Response.json(resume)
            : Response.json({ error: "Resume not found" }, { status: 404 });
        }),
      ),
    },
    "/profile/listResumes": {
      POST: yield* apiRoute(
        Effect.fnUntraced(function* (req) {
          return Response.json(yield* listResumes(serviceInput(yield* requestJson(req))));
        }),
      ),
    },
    "/profile/deleteResume": {
      POST: yield* apiRoute(
        Effect.fnUntraced(function* (req) {
          const deleted = yield* deleteResume(serviceInput(yield* requestJson(req)));
          return deleted
            ? Response.json(deleted)
            : Response.json({ error: "Resume not found" }, { status: 404 });
        }),
      ),
    },
  };
  yield* Effect.acquireRelease(
    Effect.sync(() =>
      Bun.serve({
        port: settings.apiPort,
        routes,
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
