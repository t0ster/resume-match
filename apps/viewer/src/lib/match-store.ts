import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { openFileMatchStore } from "@/packages/match-store/file-store";
import {
  listCandidateJobs,
  listCandidates,
  loadJobMatch as loadUsecaseJobMatch,
  matchJob,
  rematchJob,
  runAllClassifiers,
  setJobMessageSent,
} from "@/packages/usecase-v0";

// Server functions compose filesystem storage with the use cases; failures reject on the client.
// Loads skip output serialization type checks: classifier results carry nested unions the
// serializer's type validation cannot follow, but they are JSON.

const storeInput = z.object({ store: z.string() });
const candidateInput = storeInput.extend({ candidate: z.string() });
const jobInput = candidateInput.extend({ job: z.string() });

/** Lists the store's candidate ids, sorted. */
export const loadCandidates = createServerFn({ method: "GET" })
  .validator(storeInput)
  .handler(({ data: { store } }) => listCandidates(openFileMatchStore(store)));

/** Lists every job of the store for one candidate, newest posting first. */
export const loadCandidateJobs = createServerFn({ method: "GET", strict: { output: false } })
  .validator(candidateInput)
  .handler(({ data: { store, candidate } }) =>
    listCandidateJobs(openFileMatchStore(store), candidate),
  );

/** Loads the resolved candidate–job match, or null while the job is not matched. */
export const loadJobMatch = createServerFn({ method: "GET", strict: { output: false } })
  .validator(jobInput)
  .handler(({ data: { store, candidate, job } }) =>
    loadUsecaseJobMatch(openFileMatchStore(store), candidate, job),
  );

/** Matches one job against the candidate. */
export const runMatch = createServerFn({ method: "POST" })
  .validator(jobInput)
  .handler(({ data: { store, candidate, job } }) =>
    matchJob(openFileMatchStore(store), candidate, job),
  );

/** Re-extracts the job's criterions and re-matches the candidate, overwriting both. */
export const rerunMatch = createServerFn({ method: "POST" })
  .validator(jobInput)
  .handler(({ data: { store, candidate, job } }) =>
    rematchJob(openFileMatchStore(store), candidate, job),
  );

/** Sets the shared message_sent job tag without changing any other tags. */
export const setMessageSent = createServerFn({ method: "POST" })
  .validator(storeInput.extend({ job: z.string(), sent: z.boolean() }))
  .handler(({ data: { store, job, sent } }) =>
    setJobMessageSent(openFileMatchStore(store), job, { sent }),
  );

/** Runs every classifier on a job for the candidate, overwriting stored results. */
export const runClassifiers = createServerFn({ method: "POST" })
  .validator(jobInput)
  .handler(({ data: { store, candidate, job } }) =>
    runAllClassifiers(openFileMatchStore(store), candidate, job),
  );
