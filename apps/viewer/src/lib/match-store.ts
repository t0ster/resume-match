import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { classifiers } from "#/lib/classifiers";
import type { ClassifierId } from "@/packages/classify";
import {
  classifyJob,
  listCandidateJobs,
  listCandidates,
  loadCandidateJob as loadUsecaseCandidateJob,
  matchJob,
} from "@/packages/usecase-v0";

// Server functions over a match store; the usecase-v0 package owns its layout and pipeline.
// Loads skip output serialization type checks: match.json metadata is typed `unknown` but is JSON.

export type Outcome<T = undefined> = { ok: true; data: T } | { ok: false; error: string };

const storeInput = z.object({ store: z.string() });
const candidateInput = storeInput.extend({ candidate: z.string() });
const jobInput = candidateInput.extend({ job: z.string() });

/** Lists the store's candidate ids. */
export const loadCandidates = createServerFn({ method: "GET" })
  .validator(storeInput)
  .handler(({ data: { store } }) => outcome(() => listCandidates(store)));

/** Lists every job of the store for one candidate with classifier scores and met counts. */
export const loadCandidateJobs = createServerFn({ method: "GET", strict: { output: false } })
  .validator(candidateInput)
  .handler(({ data: { store, candidate } }) => outcome(() => listCandidateJobs(store, candidate)));

/** Loads one job for a candidate; matching may still be in progress. */
export const loadCandidateJob = createServerFn({ method: "GET", strict: { output: false } })
  .validator(jobInput)
  .handler(({ data: { store, candidate, job } }) =>
    outcome(() => loadUsecaseCandidateJob(store, candidate, job)),
  );

/** Matches one job against the candidate. */
export const runMatch = createServerFn({ method: "POST" })
  .validator(jobInput)
  .handler(({ data: { store, candidate, job } }) => outcome(() => matchJob(store, candidate, job)));

/** Runs one classifier on a job for the candidate. */
export const runClassifier = createServerFn({ method: "POST" })
  .validator(
    jobInput.extend({
      classifier: z.enum(Object.keys(classifiers) as [ClassifierId, ...ClassifierId[]]),
    }),
  )
  .handler(({ data: { store, candidate, job, classifier } }) =>
    outcome(() => classifyJob(store, candidate, job, classifier)),
  );

/** Server function results cross the network, so failures become values instead of throws. */
async function outcome<T>(body: () => Promise<T>): Promise<Outcome<T>> {
  try {
    return { ok: true, data: await body() };
  } catch (error) {
    return { ok: false, error: (error as Error).message };
  }
}
