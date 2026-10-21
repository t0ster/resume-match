/**
 * Backend-wide server-to-server HTTP API. POST paths identify the owning service and operation;
 * user IDs are supplied by trusted callers, not authenticated here. Services own input validation;
 * their ZodErrors return 400.
 * Run with `bun run api:serve`; API_PORT defaults to 47382.
 *
 * @packageDocumentation
 */
import * as restate from "@restatedev/restate-sdk-clients";
import { z } from "zod";

import { crawler } from "#packages/crawler";
import { getCrawlStatusInputSchema, startCrawlInputSchema } from "#packages/crawler/schema";
import { getMatch, jobProcessing, listJobs } from "#packages/job-processing";
import { matchJobInputSchema } from "#packages/job-processing/schema";
import { deleteCandidate, getCandidate, listCandidates, profileService } from "#packages/profile";

const config = z
  .object({
    API_PORT: z.coerce.number().int().min(1).max(65535).default(47382),
    RESTATE_INGRESS_URL: z.url(),
  })
  .parse({
    API_PORT: process.env.API_PORT,
    RESTATE_INGRESS_URL: process.env.RESTATE_INGRESS_URL,
  });
const ingress = restate.connect({ url: config.RESTATE_INGRESS_URL });

// Read only the transport's idempotency key; Restate validates the complete operation input.
function candidateIdempotencyKey(input: unknown): string | undefined {
  if (typeof input !== "object" || input === null || !("metadata" in input)) return;
  const { metadata } = input;
  if (typeof metadata !== "object" || metadata === null || !("id" in metadata)) return;
  return typeof metadata.id === "string" ? metadata.id : undefined;
}

/**
 * Calls a Restate handler with raw JSON; the handler validates it. Restate HTTP errors propagate
 * to the error handler; transport failures reject with RestateUnavailableError.
 */
async function callRestate(
  service: string,
  handler: string,
  input: unknown,
  { idempotencyKey }: { idempotencyKey?: string } = {},
): Promise<unknown> {
  // The generic SDK call accepts raw JSON without asserting that it is already validated.
  return withRestateErrors(() =>
    ingress.call<unknown, unknown>({
      service,
      handler,
      parameter: input,
      opts: restate.rpc.opts({
        idempotencyKey,
        input: restate.serde.json,
        output: restate.serde.json,
      }),
    }),
  );
}

/** Runs a Restate ingress request; transport failures reject with RestateUnavailableError. */
async function withRestateErrors<T>(request: () => PromiseLike<T>): Promise<T> {
  try {
    return await request();
  } catch (error) {
    if (error instanceof restate.HttpCallError) throw error;
    throw new RestateUnavailableError();
  }
}

/** Restate ingress could not be reached or answered unexpectedly. */
class RestateUnavailableError extends Error {
  override name = "RestateUnavailableError";
}

/** Passes a request body to a service function, which validates its own input. */
function serviceInput<T>(body: unknown): T {
  // SAFETY: service functions parse their input before use.
  return body as T;
}

Bun.serve({
  port: config.API_PORT,
  routes: {
    "/profile/createCandidate": {
      POST: async (req) => {
        const input: unknown = await req.json();
        return Response.json(
          await callRestate(profileService.name, "createCandidate", input, {
            idempotencyKey: candidateIdempotencyKey(input),
          }),
          { status: 202 },
        );
      },
    },
    "/job-processing/matchJob": {
      POST: async (req) => {
        const { userId, candidateId, jobId } = matchJobInputSchema.parse(await req.json());
        return Response.json(
          await withRestateErrors(() =>
            ingress.objectClient(jobProcessing, jobId).matchJob({ userId, candidateId }),
          ),
          { status: 202 },
        );
      },
    },
    "/job-processing/listJobs": {
      POST: async () => Response.json(await listJobs()),
    },
    "/job-processing/getMatch": {
      POST: async (req) => {
        const match = await getMatch(serviceInput(await req.json()));
        return match
          ? Response.json(match)
          : Response.json({ error: "Match not found" }, { status: 404 });
      },
    },
    "/crawler/crawlJobs": {
      POST: async (req) => {
        const { userId, urls } = startCrawlInputSchema.parse(await req.json());
        await withRestateErrors(() =>
          ingress.objectSendClient(crawler, userId).crawlJobs({ urls }),
        );
        return Response.json({ userId }, { status: 202 });
      },
    },
    "/crawler/getCrawlStatus": {
      POST: async (req) => {
        const { userId } = getCrawlStatusInputSchema.parse(await req.json());
        return Response.json(
          await withRestateErrors(() => ingress.objectClient(crawler, userId).getCrawlStatus()),
        );
      },
    },
    "/profile/getCandidate": {
      POST: async (req) => {
        const candidate = await getCandidate(serviceInput(await req.json()));
        return candidate
          ? Response.json(candidate)
          : Response.json({ error: "Candidate not found" }, { status: 404 });
      },
    },
    "/profile/listCandidates": {
      POST: async (req) => {
        return Response.json(await listCandidates(serviceInput(await req.json())));
      },
    },
    "/profile/deleteCandidate": {
      POST: async (req) => {
        const deleted = await deleteCandidate(serviceInput(await req.json()));
        return deleted
          ? Response.json(deleted)
          : Response.json({ error: "Candidate not found" }, { status: 404 });
      },
    },
  },
  fetch() {
    return Response.json({ error: "Not found" }, { status: 404 });
  },
  error(error) {
    if (error instanceof SyntaxError) {
      return Response.json({ error: "Invalid JSON" }, { status: 400 });
    }
    if (error instanceof z.ZodError) {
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
        return Response.json({ error: "Candidate already exists" }, { status: 409 });
      }
      return Response.json({ error: "Restate request failed" }, { status: 502 });
    }
    if (error instanceof RestateUnavailableError) {
      return Response.json({ error: "Restate request failed" }, { status: 502 });
    }
    // Do not log request bodies or upstream errors: they may contain resumes or user metadata.
    console.error("Backend API request failed", { errorType: error.name });
    return Response.json({ error: "Internal server error" }, { status: 500 });
  },
});
