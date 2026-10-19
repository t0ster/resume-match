import { useRouteContext } from "@tanstack/react-router";
import { createStore } from "@xstate/store-react";
import { z } from "zod";

import { classifiers } from "#/lib/classifiers";
import {
  loadCandidateJobs,
  loadJobMatch,
  rerunMatch,
  runClassifiers,
  runMatch,
  setMessageSent,
} from "#/lib/match-store";
import type { ClassifierId } from "@/packages/classify";
import type { CandidateJobMatch, JobSummary } from "@/packages/usecase-v0";

export const sortColumns = [
  "job",
  "message_sent",
  "salary",
  "required",
  "preferred",
  ...Object.keys(classifiers),
] as ["job", "message_sent", "salary", "required", "preferred", ...ClassifierId[]];
export type SortColumn = (typeof sortColumns)[number];
export type SortOrder = "asc" | "desc";

/** URL search params of the viewer; the only place that knows their names. */
export const viewerSearchSchema = z.object({
  store: z.string().optional(),
  candidate: z.string().optional(),
  job: z.string().optional(),
  sort: z.enum(sortColumns).optional(),
  order: z.enum(["asc", "desc"]).optional(),
});
export type ViewerSearch = z.infer<typeof viewerSearchSchema>;

/** What the user is looking at; mirrors the URL and changes only through navigation. */
export interface ViewerView {
  store?: string;
  candidate?: string;
  jobId?: string;
  sort?: { column: SortColumn; order: SortOrder };
}

export function toView(search: unknown): ViewerView {
  // Invalid params are ignored here; the route's own validation reports them.
  const { store, candidate, job, sort, order } = viewerSearchSchema.catch({}).parse(search);
  return { store, candidate, jobId: job, sort: sort && { column: sort, order: order ?? "asc" } };
}

export function toSearch(view: ViewerView): ViewerSearch {
  return {
    store: view.store,
    candidate: view.candidate,
    job: view.jobId,
    sort: view.sort?.column,
    order: view.sort?.order,
  };
}

/** A running or finished action; the error stays until the action runs again. */
export interface ActionState {
  running: boolean;
  error?: string;
}

/** Data loaded from one match store, the one at `storePath`. */
interface StoreData {
  candidates?: string[];
  /** By candidate id, newest posting first. */
  jobs: Record<string, JobSummary[]>;
  /** Failed reloads of a candidate's jobs; the previous rows stay shown. */
  jobsReloadErrors: Record<string, string>;
  /** By {@link candidateJobKey}; null while the job is not matched. */
  matches: Record<string, CandidateJobMatch | null>;
  /** By job id: message status is shared by all candidates. */
  messageSentUpdates: Record<string, ActionState>;
  /** By job id: run-all overwrites results of job classifiers shared by all candidates. */
  classifierRuns: Record<string, ActionState>;
  /** By {@link candidateJobKey}. */
  matchRuns: Record<string, ActionState>;
}

export interface ViewerContext extends StoreData {
  view: ViewerView;
  /**
   * Match store the data came from, set by candidatesLoaded, which loaders push first. Loaders
   * push a new store's data before the view switches to it, so data follows this path.
   */
  storePath?: string;
}

export function candidateJobKey(candidate: string, jobId: string): string {
  return `${candidate}\n${jobId}`;
}

const emptyStoreData: StoreData = {
  candidates: undefined,
  jobs: {},
  jobsReloadErrors: {},
  matches: {},
  messageSentUpdates: {},
  classifierRuns: {},
  matchRuns: {},
};

/** Context for another match store's candidates: drops the previous store's data. */
function forStorePath(context: ViewerContext, store: string): ViewerContext {
  return context.storePath === store
    ? context
    : { ...context, ...emptyStoreData, storePath: store };
}

/** Navigation the store's effects use; the router is created per request, after the store. */
export interface ViewerStoreDeps {
  navigate(search: ViewerSearch): Promise<void>;
}

interface JobScope {
  candidate: string;
  jobId: string;
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Server input for an action on a job of the current view; undefined without a candidate. */
function jobInput(context: ViewerContext, jobId: string) {
  const { storePath } = context;
  const { candidate } = context.view;
  return storePath && candidate ? { store: storePath, candidate, job: jobId } : undefined;
}

/**
 * The viewer's single store: the URL view, data of one match store, and action state. Loaders
 * push data; actions run server calls in effects and reload the jobs when they settle.
 */
export function createViewerStore(deps: ViewerStoreDeps) {
  return createStore({
    context: { view: {}, ...emptyStoreData } as ViewerContext,
    on: {
      hydrated: (_, event: { context: ViewerContext }) => event.context,

      viewChanged: (context, event: { view: ViewerView }) => ({ ...context, view: event.view }),

      // Pushed by loaders.

      candidatesLoaded: (context, event: { store: string; candidates: string[] }) => ({
        ...forStorePath(context, event.store),
        candidates: event.candidates,
      }),

      jobsLoaded: (context, event: { candidate: string; jobs: JobSummary[] }) =>
        withJobs(context, event),

      matchLoaded: (context, event: JobScope & { match: CandidateJobMatch | null }) =>
        withMatch(context, event),

      reloadJobs: (context, event: { candidate: string }, enqueue) => {
        const { storePath } = context;
        if (!storePath) return;
        enqueue.effect(async ({ trigger }) => {
          try {
            const jobs = await loadCandidateJobs({
              data: { store: storePath, candidate: event.candidate },
            });
            trigger.jobsLoaded({ candidate: event.candidate, jobs });
          } catch (error) {
            trigger.jobsReloadFailed({ candidate: event.candidate, error: message(error) });
          }
        });
        return context;
      },

      jobsReloadFailed: (context, event: { candidate: string; error: string }) => ({
        ...context,
        jobsReloadErrors: { ...context.jobsReloadErrors, [event.candidate]: event.error },
      }),

      // Navigation changes the URL only; the view follows through viewChanged.

      openStore: (context, event: { store: string }, enqueue) => {
        enqueue.effect(() => deps.navigate({ store: event.store }));
        return context;
      },

      switchCandidate: (context, event: { candidate: string }, enqueue) => {
        enqueue.effect(() =>
          deps.navigate(toSearch({ ...context.view, candidate: event.candidate })),
        );
        return context;
      },

      sortBy: (context, event: { column: SortColumn }, enqueue) => {
        const current = context.view.sort;
        // Scores read best-first, so a fresh numeric sort starts descending.
        const order: SortOrder =
          current?.column === event.column
            ? current.order === "asc"
              ? "desc"
              : "asc"
            : event.column === "job"
              ? "asc"
              : "desc";
        enqueue.effect(() =>
          deps.navigate(toSearch({ ...context.view, sort: { column: event.column, order } })),
        );
        return context;
      },

      openJob: (context, event: { jobId: string }, enqueue) => {
        enqueue.effect(() => deps.navigate(toSearch({ ...context.view, jobId: event.jobId })));
        return context;
      },

      openJobList: (context, _: object, enqueue) => {
        enqueue.effect(() => deps.navigate(toSearch({ ...context.view, jobId: undefined })));
        return context;
      },

      // Actions record the candidate and job they started for, so a late result updates the right entry.

      setMessageSent: (context, event: { jobId: string; sent: boolean }, enqueue) => {
        const input = jobInput(context, event.jobId);
        if (!input) return;
        const scope = { candidate: input.candidate, jobId: event.jobId };
        enqueue.effect(async ({ trigger }) => {
          try {
            await setMessageSent({
              data: { store: input.store, job: input.job, sent: event.sent },
            });
            trigger.messageSentSettled(scope);
          } catch (error) {
            trigger.messageSentSettled({ ...scope, error: message(error) });
          }
        });
        return {
          ...context,
          messageSentUpdates: { ...context.messageSentUpdates, [event.jobId]: { running: true } },
        };
      },

      messageSentSettled: (context, event: JobScope & { error?: string }, enqueue) => {
        enqueue.trigger.reloadJobs({ candidate: event.candidate });
        return {
          ...context,
          messageSentUpdates: {
            ...context.messageSentUpdates,
            [event.jobId]: { running: false, error: event.error },
          },
        };
      },

      runClassifiers: (context, event: { jobId: string }, enqueue) => {
        const input = jobInput(context, event.jobId);
        if (!input) return;
        const scope = { candidate: input.candidate, jobId: event.jobId };
        enqueue.effect(async ({ trigger }) => {
          try {
            await runClassifiers({ data: input });
            trigger.classifiersSettled(scope);
          } catch (error) {
            trigger.classifiersSettled({ ...scope, error: message(error) });
          }
        });
        return {
          ...context,
          classifierRuns: { ...context.classifierRuns, [event.jobId]: { running: true } },
        };
      },

      classifiersSettled: (context, event: JobScope & { error?: string }, enqueue) => {
        // Run-all saves each result as it finishes, so a failed run may still have changed rows.
        enqueue.trigger.reloadJobs({ candidate: event.candidate });
        return {
          ...context,
          classifierRuns: {
            ...context.classifierRuns,
            [event.jobId]: { running: false, error: event.error },
          },
        };
      },

      runMatch: (context, event: { jobId: string; rerun?: boolean }, enqueue) => {
        const input = jobInput(context, event.jobId);
        if (!input) return;
        const scope = { candidate: input.candidate, jobId: event.jobId };
        enqueue.effect(async ({ trigger }) => {
          try {
            await (event.rerun ? rerunMatch({ data: input }) : runMatch({ data: input }));
            trigger.matchLoaded({ ...scope, match: await loadJobMatch({ data: input }) });
            trigger.matchSettled(scope);
          } catch (error) {
            trigger.matchSettled({ ...scope, error: message(error) });
          }
        });
        const key = candidateJobKey(scope.candidate, event.jobId);
        return { ...context, matchRuns: { ...context.matchRuns, [key]: { running: true } } };
      },

      matchSettled: (context, event: JobScope & { error?: string }, enqueue) => {
        // Matching changes the job list's matched status and met counts.
        enqueue.trigger.reloadJobs({ candidate: event.candidate });
        const key = candidateJobKey(event.candidate, event.jobId);
        return {
          ...context,
          matchRuns: { ...context.matchRuns, [key]: { running: false, error: event.error } },
        };
      },
    },
  });
}

function withJobs(context: ViewerContext, event: { candidate: string; jobs: JobSummary[] }) {
  const { [event.candidate]: _, ...jobsReloadErrors } = context.jobsReloadErrors;
  return { ...context, jobs: { ...context.jobs, [event.candidate]: event.jobs }, jobsReloadErrors };
}

function withMatch(context: ViewerContext, event: JobScope & { match: CandidateJobMatch | null }) {
  const key = candidateJobKey(event.candidate, event.jobId);
  return { ...context, matches: { ...context.matches, [key]: event.match } };
}

export type ViewerStore = ReturnType<typeof createViewerStore>;

/** The viewer store of the current router: one per request on the server, one per tab. */
export function useViewerStore(): ViewerStore {
  return useRouteContext({ from: "__root__", select: (context) => context.viewer });
}
