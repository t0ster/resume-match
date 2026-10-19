import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { openFileMatchStore } from "@/packages/match-store/file-store";
import {
  listCandidateJobs,
  listCandidates,
  loadCandidateJob as loadUsecaseCandidateJob,
  matchJob,
  rematchJob,
  runAllClassifiers as runUsecaseClassifiers,
  setJobMessageSent,
} from "@/packages/usecase-v0";

// Server functions compose filesystem storage with the use cases.
// Loads skip output serialization type checks: source metadata is typed unknown but is JSON.

export type Outcome<T = undefined> = { ok: true; data: T } | { ok: false; error: string };

const storeInput = z.object({ store: z.string() });
const candidateInput = storeInput.extend({ candidate: z.string() });
const jobInput = candidateInput.extend({ job: z.string() });

/** Lists the store's candidate ids. */
export const loadCandidates = createServerFn({ method: "GET" })
  .validator(storeInput)
  .handler(({ data: { store } }) => outcome(() => listCandidates(openFileMatchStore(store))));

/** Lists every job of the store for one candidate with classifier scores and met counts. */
export const loadCandidateJobs = createServerFn({ method: "GET", strict: { output: false } })
  .validator(candidateInput)
  .handler(({ data: { store, candidate } }) =>
    outcome(() => listCandidateJobs(openFileMatchStore(store), candidate)),
  );

/** Loads one job for a candidate; matching may still be in progress. */
export const loadCandidateJob = createServerFn({ method: "GET", strict: { output: false } })
  .validator(jobInput)
  .handler(({ data: { store, candidate, job } }) =>
    outcome(() => loadUsecaseCandidateJob(openFileMatchStore(store), candidate, job)),
  );

/** Matches one job against the candidate. */
export const runMatch = createServerFn({ method: "POST" })
  .validator(jobInput)
  .handler(({ data: { store, candidate, job } }) =>
    outcome(() => matchJob(openFileMatchStore(store), candidate, job)),
  );

/** Re-extracts the job's criterions and re-matches the candidate, overwriting both. */
export const rerunMatch = createServerFn({ method: "POST" })
  .validator(jobInput)
  .handler(({ data: { store, candidate, job } }) =>
    outcome(() => rematchJob(openFileMatchStore(store), candidate, job)),
  );

/** Sets the shared message_sent job tag without changing any other tags. */
export const setMessageSent = createServerFn({ method: "POST" })
  .validator(storeInput.extend({ job: z.string(), sent: z.boolean() }))
  .handler(({ data: { store, job, sent } }) =>
    outcome(() => setJobMessageSent(openFileMatchStore(store), job, { sent })),
  );

/** Runs every classifier on a job for the candidate, overwriting stored results. */
export const runClassifiers = createServerFn({ method: "POST" })
  .validator(jobInput)
  .handler(({ data: { store, candidate, job } }) =>
    outcome(() => runUsecaseClassifiers(openFileMatchStore(store), candidate, job)),
  );

/** Server function results cross the network, so failures become values instead of throws. */
async function outcome<T>(body: () => Promise<T>): Promise<Outcome<T>> {
  try {
    return { ok: true, data: await body() };
  } catch (error) {
    return { ok: false, error: (error as Error).message };
  }
}
