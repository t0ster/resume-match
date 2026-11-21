import { createFileRoute } from "@tanstack/react-router"
import {
  jobListQueryOptions,
  jobActionMutationKey,
  resumesQueryOptions,
} from "#pages/app/api/app.queries.ts"
import type { JobListSort } from "@repo/backend/job-list/schema"
import { AppPage } from "#pages/app/app-page"
import {
  decodeJobFilters,
  encodeJobFilters,
} from "#pages/app/model/job-filters.ts"

/**
 * `?resume=<id>` selects the resume scope (absent: all resumes); `?job=<id>` is the open job;
 * `?version=<id>` is the open job's picked resume version (absent: the best one).
 * `?sort=` orders the job list (absent: newest first).
 * `?posted=`, `?sources=`, `?countries=`, `?excludedCountries=` and `?workTypes=` filter the job
 * list (see `JobFiltersSearch`); invalid ones are dropped.
 * Blank values are ignored. The router parses search values as JSON, so a hand-typed numeric ID
 * such as `?resume=123` arrives as a number and is turned back into its string.
 */
function validateSearch(search: Record<string, unknown>): {
  resume?: string
  job?: string
  version?: string
  sort?: JobListSort
  posted?: string
  sources?: string
  countries?: string
  excludedCountries?: string
  workTypes?: string
} {
  return {
    resume: searchId(search.resume),
    job: searchId(search.job),
    version: searchId(search.version),
    sort: searchSort(search.sort),
    ...encodeJobFilters(
      decodeJobFilters({
        posted: searchId(search.posted),
        sources: searchId(search.sources),
        countries: searchId(search.countries),
        excludedCountries: searchId(search.excludedCountries),
        workTypes: searchId(search.workTypes),
      })
    ),
  }
}

const sorts: ReadonlyArray<JobListSort> = [
  "oldest",
  "best-match",
  "worst-match",
]

/** Newest is the default, so it stays out of the URL. */
function searchSort(value: unknown): JobListSort | undefined {
  return sorts.find((sort) => sort === value)
}

function searchId(value: unknown): string | undefined {
  const id =
    typeof value === "string"
      ? value
      : typeof value === "number" || typeof value === "boolean"
        ? String(value)
        : undefined
  return id !== undefined && /\S/.test(id) ? id : undefined
}

export const Route = createFileRoute("/")({
  validateSearch,
  loaderDeps: ({ search }) => ({
    resume: search.resume,
    sort: search.sort,
    posted: search.posted,
    sources: search.sources,
    countries: search.countries,
    excludedCountries: search.excludedCountries,
    workTypes: search.workTypes,
  }),
  // Server-rendered HTML holds the resume listing and the first page of the Inbox. Failed reads
  // are not cached, so the page reads them again and shows the failure itself. Custom posted days
  // are read in the browser: they turn into instants in the user's time zone.
  loader: async ({ context: { queryClient }, deps }) => {
    const filters = decodeJobFilters(deps)
    await Promise.all([
      queryClient.query(resumesQueryOptions).catch(() => undefined),
      queryClient.isMutating({ mutationKey: jobActionMutationKey }) === 0 &&
        filters.posted.kind !== "days" &&
        queryClient
          .fetchInfiniteQuery(
            jobListQueryOptions({
              folder: { kind: "inbox" },
              sort: deps.sort ?? "newest",
              resumeId: deps.resume,
              query: "",
              filters,
            })
          )
          .catch(() => undefined),
    ])
  },
  // The page shows one user's resumes and job list.
  headers: () => ({ "Cache-Control": "private, no-store" }),
  component: AppPage,
  head: () => ({
    meta: [{ title: "Job triage · Resume match" }],
  }),
})
