import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { classifiers } from "#/lib/classifiers";
import {
  type ClassifierId,
  classifyFolderJob,
  listFolderJobs,
  loadFolderJob as loadUsecaseFolderJob,
  matchFolderJob,
} from "@/packages/usecase-v0";

// Server functions over a match folder; the usecase-v0 package owns its layout and pipeline.
// Loads skip output serialization type checks: match.json metadata is typed `unknown` but is JSON.

export type Outcome<T = undefined> = { ok: true; data: T } | { ok: false; error: string };

const folderInput = z.object({ path: z.string() });
const jobInput = folderInput.extend({ job: z.string() });

/** Lists every job of the folder with its classifier scores and met counts. */
export const loadFolder = createServerFn({ method: "GET", strict: { output: false } })
  .validator(folderInput)
  .handler(({ data: { path } }) => outcome(() => listFolderJobs(path)));

/** Loads one job of the folder; the folder may still be in progress. */
export const loadFolderJob = createServerFn({ method: "GET", strict: { output: false } })
  .validator(jobInput)
  .handler(({ data: { path, job } }) => outcome(() => loadUsecaseFolderJob(path, job)));

/** Matches one job against the folder's candidate.json. */
export const runMatch = createServerFn({ method: "POST" })
  .validator(jobInput)
  .handler(({ data: { path, job } }) => outcome(() => matchFolderJob(path, job)));

/** Runs one classifier on a job. */
export const runClassifier = createServerFn({ method: "POST" })
  .validator(
    jobInput.extend({
      classifier: z.enum(Object.keys(classifiers) as [ClassifierId, ...ClassifierId[]]),
    }),
  )
  .handler(({ data: { path, job, classifier } }) =>
    outcome(() => classifyFolderJob(path, job, classifier)),
  );

/** Server function results cross the network, so failures become values instead of throws. */
async function outcome<T>(body: () => Promise<T>): Promise<Outcome<T>> {
  try {
    return { ok: true, data: await body() };
  } catch (error) {
    return { ok: false, error: (error as Error).message };
  }
}
