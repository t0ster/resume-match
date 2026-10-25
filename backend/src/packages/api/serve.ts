/**
 * Backend-wide server-to-server HTTP API. POST paths identify the owning service and operation;
 * user IDs are supplied by trusted callers, not authenticated here. Services own input validation;
 * their InvalidInputErrors return 400.
 * Run with `bun run serve`; API_PORT defaults to 47382.
 *
 * @packageDocumentation
 */
import * as restate from "@restatedev/restate-sdk-clients";
import { Effect } from "effect";
import { z } from "zod";

import { InvalidInputError, NotFoundError, parseInput } from "#lib/errors";
import { type FailureSchema, decodeTerminalErrorMetadata } from "#lib/restate-effect";
import { settings } from "#lib/settings";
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

const profile = ingress.serviceClient(profileService);

/**
 * Body of an idempotent operation: its input and the caller's request ID, reused across retries of
 * one logical request as the Restate idempotency key. The handler validates `input`.
 */
const idempotentRequestSchema = z.object({
  requestId: z.string().regex(/\S/),
  input: z.unknown(),
});

/** The body of a Restate ingress error response; `metadata` carries a typed Effect error. */
const ingressErrorBodySchema = z.object({
  metadata: z.record(z.string(), z.string()).optional(),
});

/** The declared Effect error of a failed Restate call; undefined for any other failure. */
function restateCallFailure<E>(error: unknown, failure: FailureSchema<E>): E | undefined {
  if (!(error instanceof restate.HttpCallError)) return undefined;
  let body: unknown;
  try {
    body = JSON.parse(error.responseText);
  } catch {
    return undefined;
  }
  const parsed = ingressErrorBodySchema.safeParse(body);
  return parsed.success ? decodeTerminalErrorMetadata(parsed.data.metadata, failure) : undefined;
}

/** Passes a request body to a service function or Restate handler, which validates its own input. */
function serviceInput<T>(body: unknown): T {
  // SAFETY: service functions and Restate handlers parse their input before use.
  return body as T;
}

/** Body of Restate's output of a completed invocation that failed. */
const restateFailureBodySchema = z.object({ message: z.string().min(1) });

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
    const { message } = restateFailureBodySchema.parse(await response.json());
    return { status: "failed", error: message };
  }
  if (!response.ok) throw new Error(`Restate output request failed with ${response.status}`);
  return {
    status: "ready",
    jobId: prepareJobHandlerOutputSchema.parse(await response.json()).jobId,
  };
}

Bun.serve({
  port: settings.apiPort,
  routes: {
    "/profile/createResume": {
      POST: async (req) => {
        const { requestId, input } = parseInput(idempotentRequestSchema, await req.json());
        const created = await profile.createResume(
          serviceInput(input),
          restate.rpc.opts({ idempotencyKey: requestId }),
        );
        return Response.json(created, { status: 202 });
      },
    },
    "/job-processing/listLatestJobs": {
      POST: async () => Response.json(await Effect.runPromise(listLatestJobs())),
    },
    "/job-processing/importUrls": {
      POST: async (req) => {
        const { userId, ...input } = parseInput(importUrlsInputSchema, await req.json());
        const imports = ingress.objectClient(jobImports.definition, userId);
        return Response.json(await imports.importUrls(input), { status: 202 });
      },
    },
    "/job-processing/listImports": {
      POST: async (req) => {
        const { userId } = parseInput(listImportsInputSchema, await req.json());
        return Response.json(
          await ingress.objectClient(jobImports.definition, userId).listImports(),
        );
      },
    },
    "/job-processing/matchJob": {
      POST: async (req) => {
        const input = parseInput(matchJobInputSchema, await req.json());
        try {
          await ingress.serviceClient(userJobMatching.definition).start(input);
        } catch (error) {
          switch (restateCallFailure(error, userJobMatching.failures.start)?._tag) {
            case "MatchingResumeNotFound":
              return Response.json({ error: "Resume not found" }, { status: 404 });
            case "MatchingResumeNotReady":
              return Response.json({ error: "Resume is not ready for matching" }, { status: 412 });
            case "JobNotPrepared":
              return Response.json({ error: "Job is not prepared for matching" }, { status: 412 });
          }
          throw error;
        }
        return Response.json({} satisfies MatchJobOutput, { status: 202 });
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
        const preparation = await Effect.runPromise(getJobPreparation(jobId));
        return preparation
          ? Response.json(preparation)
          : Response.json({ error: "Job not found" }, { status: 404 });
      },
    },
    "/handjob/listLabels": {
      POST: async (req) =>
        Effect.runPromise(
          listLabels(serviceInput(await req.json())).pipe(
            Effect.match({
              onSuccess: (saved) => Response.json(saved),
              onFailure: (error) =>
                Response.json(
                  {
                    error:
                      error instanceof InvalidInputError
                        ? "Invalid operation input"
                        : "Label storage unavailable",
                  },
                  { status: error instanceof InvalidInputError ? 400 : 503 },
                ),
            }),
          ),
        ),
    },
    "/handjob/createLabel": {
      POST: async (req) =>
        Effect.runPromise(
          createLabel(serviceInput(await req.json())).pipe(
            Effect.match({
              onSuccess: (saved) => Response.json(saved, { status: 201 }),
              onFailure: (error) =>
                Response.json(
                  {
                    error:
                      error instanceof InvalidInputError
                        ? "Invalid operation input"
                        : "Label storage unavailable",
                  },
                  { status: error instanceof InvalidInputError ? 400 : 503 },
                ),
            }),
          ),
        ),
    },
    "/handjob/getJob": {
      POST: async (req) => Response.json(await getJob(serviceInput(await req.json()))),
    },
    "/handjob/setJobLabel": {
      POST: async (req) =>
        Effect.runPromise(
          setJobLabel(serviceInput(await req.json())).pipe(
            Effect.match({
              onSuccess: (saved) => Response.json(saved),
              onFailure: (error) => {
                if (error instanceof InvalidInputError)
                  return Response.json({ error: "Invalid operation input" }, { status: 400 });
                if (error instanceof NotFoundError)
                  return Response.json({ error: "Not found" }, { status: 404 });
                return Response.json({ error: "Label storage unavailable" }, { status: 503 });
              },
            }),
          ),
        ),
    },
    "/handjob/setJobSeen": {
      POST: async (req) => Response.json(await setJobSeen(serviceInput(await req.json()))),
    },
    "/handjob/setJobStage": {
      POST: async (req) => Response.json(await setJobStage(serviceInput(await req.json()))),
    },
    "/handjob/setJobStarred": {
      POST: async (req) => Response.json(await setJobStarred(serviceInput(await req.json()))),
    },
    "/handjob/setJobHidden": {
      POST: async (req) => Response.json(await setJobHidden(serviceInput(await req.json()))),
    },
    "/handjob/setJobNote": {
      POST: async (req) => Response.json(await setJobNote(serviceInput(await req.json()))),
    },
    "/handjob/getMatch": {
      POST: async (req) => {
        const match = await getMatch(serviceInput(await req.json()));
        return Response.json(match);
      },
    },
    "/handjob/listJobEntries": {
      POST: async (req) => {
        return Response.json(await listJobEntries(serviceInput(await req.json())));
      },
    },
    "/profile/getProfile": {
      POST: async (req) => Response.json(await getProfile(serviceInput(await req.json()))),
    },
    "/profile/updateProfile": {
      POST: async (req) => Response.json(await updateProfile(serviceInput(await req.json()))),
    },
    "/profile/getResume": {
      POST: async (req) => {
        const resume = await getResume(serviceInput(await req.json()));
        return resume
          ? Response.json(resume)
          : Response.json({ error: "Resume not found" }, { status: 404 });
      },
    },
    "/profile/listResumes": {
      POST: async (req) => {
        return Response.json(await listResumes(serviceInput(await req.json())));
      },
    },
    "/profile/deleteResume": {
      POST: async (req) => {
        const deleted = await deleteResume(serviceInput(await req.json()));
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
      if (error.status === 400) {
        return Response.json({ error: "Invalid operation input" }, { status: 400 });
      }
      if (error.status === 404) {
        return Response.json({ error: "Not found" }, { status: 404 });
      }
      if (error.status === 409) {
        return Response.json({ error: "Resume already exists" }, { status: 409 });
      }
      return Response.json({ error: "Restate request failed" }, { status: 502 });
    }
    // Do not log request bodies or upstream errors: they may contain resumes or user metadata.
    console.error("Backend API request failed", { errorType: error.name });
    return Response.json({ error: "Internal server error" }, { status: 500 });
  },
});
