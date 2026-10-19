import {
  queryOptions,
  skipToken,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { useCallback } from "react";
import { z } from "zod";

import { classifiers } from "#/lib/classifiers";
import {
  loadCandidateJobs,
  loadCandidates,
  loadJobMatch,
  rerunMatch,
  runClassifiers,
  runMatch,
  setMessageSent,
} from "#/lib/matches.functions";
import type { ClassifierId } from "@/packages/classify";
import type { JobSummary } from "@/packages/usecase-v0";

// App context: what the user is looking at. The URL is its only source.

const sortColumns = [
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
type ViewerSearch = z.infer<typeof viewerSearchSchema>;

export interface AppContext {
  storePath?: string;
  candidateId?: string;
  jobId?: string;
  /** Unset: jobs in store order, newest posting first. */
  sort?: { column: SortColumn; order: SortOrder };
}

function toAppContext({ store, candidate, job, sort, order }: ViewerSearch): AppContext {
  return {
    storePath: store,
    candidateId: candidate,
    jobId: job,
    sort: sort && { column: sort, order: order ?? "asc" },
  };
}

function toSearch(context: AppContext): ViewerSearch {
  return {
    store: context.storePath,
    candidate: context.candidateId,
    job: context.jobId,
    sort: context.sort?.column,
    order: context.sort?.order,
  };
}

/** The app context, or the part `select` picks; re-renders only when that part changes. */
export function useAppContext<T = AppContext>(
  select: (context: AppContext) => T = (context) => context as T,
): T {
  // Structural sharing keeps an unchanged selection's identity. Its types cannot check that a
  // generic selection is JSON, so they check AppContext instead; selections are JSON.
  const selectSearch = (search: ViewerSearch) => select(toAppContext(search)) as AppContext;
  return useSearch({ from: "/", select: selectSearch, structuralSharing: true }) as T;
}

/** Navigates to the app context `update` derives from the current one. */
export function useNavigateApp() {
  const navigate = useNavigate();
  return useCallback(
    (update: (context: AppContext) => AppContext) =>
      navigate({ to: "/", search: (search) => toSearch(update(toAppContext(search))) }),
    [navigate],
  );
}

/** A clicked column toggles its order; a new column starts descending, scores read best-first. */
export function nextSort(current: AppContext["sort"], column: SortColumn): AppContext["sort"] {
  if (current?.column === column) {
    return { column, order: current.order === "asc" ? "desc" : "asc" };
  }
  return { column, order: column === "job" ? "asc" : "desc" };
}

// Queries. Keys nest by store, then candidate, so invalidating a prefix refreshes its scope.

const storeKey = (storePath?: string) => ["store", storePath] as const;
const candidateKey = (storePath?: string, candidateId?: string) =>
  [...storeKey(storePath), "candidate", candidateId] as const;

export const queries = {
  /** The store's candidate ids, sorted. */
  candidates: (storePath?: string) =>
    queryOptions({
      queryKey: [...storeKey(storePath), "candidates"],
      queryFn: storePath ? () => loadCandidates({ data: { store: storePath } }) : skipToken,
    }),

  /** Every job of the store for the candidate, newest posting first. */
  jobs: (storePath?: string, candidateId?: string) =>
    queryOptions({
      queryKey: [...candidateKey(storePath, candidateId), "jobs"],
      queryFn:
        storePath && candidateId
          ? () => loadCandidateJobs({ data: { store: storePath, candidate: candidateId } })
          : skipToken,
    }),

  /** The candidate–job match; null while the job is not matched. */
  match: (storePath?: string, candidateId?: string, jobId?: string) =>
    queryOptions({
      queryKey: [...candidateKey(storePath, candidateId), "match", jobId],
      queryFn:
        storePath && candidateId && jobId
          ? async () =>
              (await loadJobMatch({
                data: { store: storePath, candidate: candidateId, job: jobId },
              })) ?? null
          : skipToken,
    }),
};

export function useCandidates() {
  const storePath = useAppContext((c) => c.storePath);
  return useQuery(queries.candidates(storePath));
}

/** The app context candidate's jobs, or the part `select` picks. */
export function useJobs<T = JobSummary[]>(select?: (jobs: JobSummary[]) => T) {
  const { storePath, candidateId } = useAppContext();
  return useQuery({ ...queries.jobs(storePath, candidateId), select });
}

/** Jobs in the app context's sort. */
export function useSortedJobs() {
  const sort = useAppContext((c) => c.sort);
  const column = sort?.column;
  const order = sort?.order;
  return useJobs(
    useCallback(
      (jobs: JobSummary[]) => (column && order ? sortJobs(jobs, { column, order }) : jobs),
      [column, order],
    ),
  );
}

/** The job's row and its position in the candidate's newest-first job list. */
export function useJobNav(jobId: string) {
  return useJobs(useCallback((jobs: JobSummary[]) => jobNav(jobs, jobId), [jobId]));
}

export function useMatch(jobId: string) {
  const { storePath, candidateId } = useAppContext();
  return useQuery(queries.match(storePath, candidateId, jobId));
}

function sortJobs(jobs: JobSummary[], sort: NonNullable<AppContext["sort"]>): JobSummary[] {
  return [...jobs].sort((a, b) => {
    const x = sortValue(a, sort.column);
    const y = sortValue(b, sort.column);
    if (x === undefined || y === undefined) return x === y ? 0 : x === undefined ? 1 : -1;
    const compared = x < y ? -1 : x > y ? 1 : 0;
    return sort.order === "asc" ? compared : -compared;
  });
}

/** Missing values sort last in either order. */
function sortValue(job: JobSummary, column: SortColumn): string | number | undefined {
  if (column === "job") return job.title;
  if (column === "message_sent") return Number(job.messageSent);
  if (column === "salary") {
    const { salary } = job;
    // Published ranges (by max) rank above relative levels, which share no scale with them.
    return salary && ("level" in salary ? salary.level : 1e9 + salary.max);
  }
  if (column === "required" || column === "preferred") {
    const count = job[column];
    return count && (count.total ? count.met / count.total : 1);
  }
  return job.classifiers[column]?.score;
}

function jobNav(jobs: JobSummary[], jobId: string) {
  const index = jobs.findIndex((job) => job.jobId === jobId);
  return {
    job: jobs[index],
    index,
    total: jobs.length,
    matchedJobs: jobs.filter((job) => job.matched).length,
    previousJobId: jobs[index - 1]?.jobId,
    nextJobId: jobs[index + 1]?.jobId,
  };
}

// Mutations. Each reads its scope when it runs and refreshes that scope's queries when it
// settles, failed or not, before it stops pending.

function requireCandidate({ storePath, candidateId }: AppContext) {
  if (!storePath || !candidateId) throw new Error("No candidate selected");
  return { storePath, candidateId };
}

/** Persists the shared message_sent job tag; this records status and sends no message. */
export function useSetMessageSent(jobId: string) {
  const context = useAppContext();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (sent: boolean) => {
      const { storePath } = requireCandidate(context);
      try {
        await setMessageSent({ data: { store: storePath, job: jobId, sent } });
      } finally {
        // The tag is shared by all candidates.
        await queryClient.invalidateQueries({ queryKey: storeKey(storePath) });
      }
    },
  });
}

/** Runs every classifier on the job for the candidate, overwriting stored results. */
export function useRunClassifiers(jobId: string) {
  const context = useAppContext();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      const { storePath, candidateId } = requireCandidate(context);
      try {
        await runClassifiers({ data: { store: storePath, candidate: candidateId, job: jobId } });
      } finally {
        // Run-all saves each result as it finishes, so a failed run may still have changed rows;
        // job classifier results are shared by all candidates.
        await queryClient.invalidateQueries({ queryKey: storeKey(storePath) });
      }
    },
  });
}

/**
 * Matches the job against the candidate; `rerun` re-extracts the job's criterions first,
 * overwriting job.json and match.json.
 */
export function useRunMatch(jobId: string) {
  const context = useAppContext();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ rerun }: { rerun: boolean }) => {
      const { storePath, candidateId } = requireCandidate(context);
      const data = { store: storePath, candidate: candidateId, job: jobId };
      try {
        await (rerun ? rerunMatch({ data }) : runMatch({ data }));
      } finally {
        // Matching changes the match and the job list's matched status and met counts.
        await queryClient.invalidateQueries({ queryKey: candidateKey(storePath, candidateId) });
      }
    },
  });
}
