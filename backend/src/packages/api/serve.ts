/**
 * Backend-wide server-to-server HTTP API. POST paths identify the owning service and operation;
 * user IDs are supplied by trusted callers, not authenticated here. Services own input validation;
 * their ZodErrors return 400.
 * Run with `bun run serve`; API_PORT defaults to 47382.
 *
 * @packageDocumentation
 */
import * as restate from "@restatedev/restate-sdk-clients";
import { z } from "zod";

import { getMatch, listLatestJobs } from "#packages/job-processing";
import {
  deleteResumeBucket,
  getResumeBucket,
  listResumeBuckets,
  profileService,
} from "#packages/profile";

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
function bucketIdempotencyKey(input: unknown): string | undefined {
  if (typeof input !== "object" || input === null || !("bucketId" in input)) return;
  return typeof input.bucketId === "string" ? input.bucketId : undefined;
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
  try {
    return await ingress.call<unknown, unknown>({
      service,
      handler,
      parameter: input,
      opts: restate.rpc.opts({
        idempotencyKey,
        input: restate.serde.json,
        output: restate.serde.json,
      }),
    });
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
    "/profile/createResumeBucket": {
      POST: async (req) => {
        const input: unknown = await req.json();
        return Response.json(
          await callRestate(profileService.name, "createResumeBucket", input, {
            idempotencyKey: bucketIdempotencyKey(input),
          }),
          { status: 202 },
        );
      },
    },
    "/job-processing/listLatestJobs": {
      POST: async () => Response.json(await listLatestJobs()),
    },
    "/job-processing/getMatch": {
      POST: async (req) => {
        const match = await getMatch(serviceInput(await req.json()));
        return match
          ? Response.json(match)
          : Response.json({ error: "Match not found" }, { status: 404 });
      },
    },
    "/profile/getResumeBucket": {
      POST: async (req) => {
        const bucket = await getResumeBucket(serviceInput(await req.json()));
        return bucket
          ? Response.json(bucket)
          : Response.json({ error: "Resume bucket not found" }, { status: 404 });
      },
    },
    "/profile/listResumeBuckets": {
      POST: async (req) => {
        return Response.json(await listResumeBuckets(serviceInput(await req.json())));
      },
    },
    "/profile/deleteResumeBucket": {
      POST: async (req) => {
        const deleted = await deleteResumeBucket(serviceInput(await req.json()));
        return deleted
          ? Response.json(deleted)
          : Response.json({ error: "Resume bucket not found" }, { status: 404 });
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
        return Response.json({ error: "Resume bucket or resume already exists" }, { status: 409 });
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
