/** Job analysis's event port. */
import type { Restate } from "@t0ster/restate-effect";
import { Context, type Effect } from "effect";

import type { JobAnalysisChanged } from "./schema";

/** Reacts to analysis writes from job analysis's durable steps. */
export interface JobAnalysisChangedListenerInterface {
  /**
   * Called after every analysis write step of a job, and by backfill, from inside a Restate
   * handler; the Restate transport resolves per invocation, so the listener's calls are journaled.
   */
  readonly jobAnalysisChanged: (
    event: JobAnalysisChanged,
  ) => Effect.Effect<void, never, Restate.Transport>;
}

/** Receives {@link JobAnalysisChanged}; provided by the Restate endpoint that serves job-analysis. */
export class JobAnalysisChangedListener extends Context.Service<
  JobAnalysisChangedListener,
  JobAnalysisChangedListenerInterface
>()("resume-match/job-analysis/JobAnalysisChangedListener") {}
