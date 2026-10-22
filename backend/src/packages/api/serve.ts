/**
 * Backend-wide server-to-server HTTP API. POST paths identify the owning service and operation;
 * user IDs are supplied by trusted callers, not authenticated here. Services own input validation;
 * their InvalidInputErrors return 400.
 * Run with `bun run serve`; API_PORT defaults to 47382.
 *
 * @packageDocumentation
 */
import * as restate from "@restatedev/restate-sdk-clients";
import { z } from "zod";

import { InvalidInputError, NotFoundError, parseInput } from "#lib/errors";
import { getMatch, listJobEntries } from "#packages/handjob";
import { jobImports, listLatestJobs } from "#packages/job-processing";
import { importUrlsInputSchema, listImportsInputSchema } from "#packages/job-processing/schema";
import { deleteResume, getResume, listResumes, profileService } from "#packages/profile";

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

const profile = ingress.serviceClient(profileService);

/**
 * Body of an idempotent operation: its input and the caller's request ID, reused across retries of
 * one logical request as the Restate idempotency key. The handler validates `input`.
 */
const idempotentRequestSchema = z.object({
  requestId: z.string().regex(/\S/),
  input: z.unknown(),
});

/** Passes a request body to a service function or Restate handler, which validates its own input. */
function serviceInput<T>(body: unknown): T {
  // SAFETY: service functions and Restate handlers parse their input before use.
  return body as T;
}

Bun.serve({
  port: config.API_PORT,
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
      POST: async () => Response.json(await listLatestJobs()),
    },
    "/job-processing/importUrls": {
      POST: async (req) => {
        const { userId, ...input } = parseInput(importUrlsInputSchema, await req.json());
        const imports = ingress.objectClient(jobImports, userId);
        return Response.json(await imports.importUrls(input), { status: 202 });
      },
    },
    "/job-processing/listImports": {
      POST: async (req) => {
        const { userId } = parseInput(listImportsInputSchema, await req.json());
        return Response.json(await ingress.objectClient(jobImports, userId).listImports());
      },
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
