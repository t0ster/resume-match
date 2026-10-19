import { useRouteContext } from "@tanstack/react-router";
import { createStore } from "@xstate/store-react";
import { z } from "zod";

import { classifiers } from "#/lib/classifiers";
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

/** Everything loaded from one store path. */
export interface StoreData {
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

export interface ViewerContext {
  view: ViewerView;
  /** By store path, so data of a store path never mixes with another's. */
  stores: Record<string, StoreData>;
}

export function candidateJobKey(candidate: string, jobId: string): string {
  return `${candidate}\n${jobId}`;
}

const emptyStoreData: StoreData = {
  jobs: {},
  jobsReloadErrors: {},
  matches: {},
  messageSentUpdates: {},
  classifierRuns: {},
  matchRuns: {},
};

/** Server calls and navigation the store's effects use. */
export interface ViewerStoreDeps {
  navigate(search: ViewerSearch): Promise<void>;
  loadCandidateJobs(input: { store: string; candidate: string }): Promise<JobSummary[]>;
  loadJobMatch(input: JobInput): Promise<CandidateJobMatch | null>;
  setMessageSent(input: { store: string; job: string; sent: boolean }): Promise<void>;
  runClassifiers(input: JobInput): Promise<void>;
  runMatch(input: JobInput): Promise<void>;
  rerunMatch(input: JobInput): Promise<void>;
}

interface JobInput {
  store: string;
  candidate: string;
  job: string;
}

interface CandidateScope {
  store: string;
  candidate: string;
}

interface JobScope extends CandidateScope {
  jobId: string;
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function withStore(
  context: ViewerContext,
  store: string,
  update: (data: StoreData) => Partial<StoreData>,
): ViewerContext {
  const data = context.stores[store] ?? emptyStoreData;
  return { ...context, stores: { ...context.stores, [store]: { ...data, ...update(data) } } };
}

/** Scope of an action started from the current view; undefined without a store and candidate. */
function viewScope(context: ViewerContext, jobId: string): JobScope | undefined {
  const { store, candidate } = context.view;
  return store && candidate ? { store, candidate, jobId } : undefined;
}

/**
 * The viewer's single store: the URL view, data loaded per store path, and action state.
 * Loaders push data; actions run server calls in effects and reload the jobs when they settle.
 */
export function createViewerStore(deps: ViewerStoreDeps) {
  return createStore({
    context: { view: {}, stores: {} } as ViewerContext,
    on: {
      hydrated: (_, event: { context: ViewerContext }) => event.context,

      viewChanged: (context, event: { view: ViewerView }) => ({ ...context, view: event.view }),

      candidatesLoaded: (context, event: { store: string; candidates: string[] }) =>
        withStore(context, event.store, () => ({ candidates: event.candidates })),

      jobsLoaded: (context, event: CandidateScope & { jobs: JobSummary[] }) =>
        withStore(context, event.store, (data) => {
          const { [event.candidate]: _, ...jobsReloadErrors } = data.jobsReloadErrors;
          return { jobs: { ...data.jobs, [event.candidate]: event.jobs }, jobsReloadErrors };
        }),

      jobsReloadFailed: (context, event: CandidateScope & { error: string }) =>
        withStore(context, event.store, (data) => ({
          jobsReloadErrors: { ...data.jobsReloadErrors, [event.candidate]: event.error },
        })),

      matchLoaded: (context, event: JobScope & { match: CandidateJobMatch | null }) =>
        withStore(context, event.store, (data) => ({
          matches: {
            ...data.matches,
            [candidateJobKey(event.candidate, event.jobId)]: event.match,
          },
        })),

      reloadJobs: (context, event: CandidateScope, enqueue) => {
        enqueue.effect(async ({ trigger }) => {
          try {
            trigger.jobsLoaded({ ...event, jobs: await deps.loadCandidateJobs(event) });
          } catch (error) {
            trigger.jobsReloadFailed({ ...event, error: message(error) });
          }
        });
        return context;
      },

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

      // Actions record the scope they started in, so a late result updates the right entry.

      setMessageSent: (context, event: { jobId: string; sent: boolean }, enqueue) => {
        const scope = viewScope(context, event.jobId);
        if (!scope) return;
        enqueue.effect(async ({ trigger }) => {
          try {
            await deps.setMessageSent({ store: scope.store, job: scope.jobId, sent: event.sent });
            trigger.messageSentSettled(scope);
          } catch (error) {
            trigger.messageSentSettled({ ...scope, error: message(error) });
          }
        });
        return withStore(context, scope.store, (data) => ({
          messageSentUpdates: { ...data.messageSentUpdates, [scope.jobId]: { running: true } },
        }));
      },

      messageSentSettled: (context, event: JobScope & { error?: string }, enqueue) => {
        enqueue.trigger.reloadJobs({ store: event.store, candidate: event.candidate });
        return withStore(context, event.store, (data) => ({
          messageSentUpdates: {
            ...data.messageSentUpdates,
            [event.jobId]: { running: false, error: event.error },
          },
        }));
      },

      runClassifiers: (context, event: { jobId: string }, enqueue) => {
        const scope = viewScope(context, event.jobId);
        if (!scope) return;
        enqueue.effect(async ({ trigger }) => {
          try {
            await deps.runClassifiers({ ...scope, job: scope.jobId });
            trigger.classifiersSettled(scope);
          } catch (error) {
            trigger.classifiersSettled({ ...scope, error: message(error) });
          }
        });
        return withStore(context, scope.store, (data) => ({
          classifierRuns: { ...data.classifierRuns, [scope.jobId]: { running: true } },
        }));
      },

      classifiersSettled: (context, event: JobScope & { error?: string }, enqueue) => {
        // Run-all saves each result as it finishes, so a failed run may still have changed rows.
        enqueue.trigger.reloadJobs({ store: event.store, candidate: event.candidate });
        return withStore(context, event.store, (data) => ({
          classifierRuns: {
            ...data.classifierRuns,
            [event.jobId]: { running: false, error: event.error },
          },
        }));
      },

      runMatch: (context, event: { jobId: string; rerun?: boolean }, enqueue) => {
        const scope = viewScope(context, event.jobId);
        if (!scope) return;
        enqueue.effect(async ({ trigger }) => {
          const input = { ...scope, job: scope.jobId };
          try {
            await (event.rerun ? deps.rerunMatch(input) : deps.runMatch(input));
            trigger.matchLoaded({ ...scope, match: await deps.loadJobMatch(input) });
            trigger.matchSettled(scope);
          } catch (error) {
            trigger.matchSettled({ ...scope, error: message(error) });
          }
        });
        const key = candidateJobKey(scope.candidate, scope.jobId);
        return withStore(context, scope.store, (data) => ({
          matchRuns: { ...data.matchRuns, [key]: { running: true } },
        }));
      },

      matchSettled: (context, event: JobScope & { error?: string }, enqueue) => {
        // Matching changes the job list's matched status and met counts.
        enqueue.trigger.reloadJobs({ store: event.store, candidate: event.candidate });
        const key = candidateJobKey(event.candidate, event.jobId);
        return withStore(context, event.store, (data) => ({
          matchRuns: { ...data.matchRuns, [key]: { running: false, error: event.error } },
        }));
      },
    },
  });
}

export type ViewerStore = ReturnType<typeof createViewerStore>;

/** The viewer store of the current router: one per request on the server, one per tab. */
export function useViewerStore(): ViewerStore {
  return useRouteContext({ from: "__root__", select: (context) => context.viewer });
}
