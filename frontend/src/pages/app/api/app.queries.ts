import { infiniteQueryOptions, queryOptions } from "@tanstack/react-query"
import type {
  ResumeNotExportable,
  ResumeTemplateId,
} from "@repo/backend/resume-export/schema"
import type { JobListCursor, JobListSort } from "@repo/backend/job-list/schema"
import { toJobListCounts } from "#pages/app/api/app.mappers.ts"
import { encodeFolder } from "#pages/app/model/folders.ts"
import type { Folder } from "#pages/app/model/folders.ts"
import {
  countryFilter,
  encodeJobFilters,
  postedRange,
} from "#pages/app/model/job-filters.ts"
import type { JobFilters } from "#pages/app/model/job-filters.ts"
import {
  getJobDetail,
  getJobMatch,
  getResumeVersion,
  listJobItems,
  listResumes,
  listLabels,
  previewResumeVersion,
} from "#pages/app/api/app.functions.ts"

/** How often the resume listing is read again while any resume is processing. */
const resumeProcessingPollMs = 2_000

/** How often a job list is read again while matches may still appear. */
export const matchProcessingPollMs = 3_000

/** Root key of the app page's queries. */
export const appQueryKey = ["app"] as const

/** The profile's labels; independent of resume scope, including when no resumes exist. */
export const labelsQueryOptions = queryOptions({
  queryKey: [...appQueryKey, "labels"],
  queryFn: () => listLabels(),
  retry: false,
})

/** Pending job writes; triage is shared by all resumes, so one key covers the job list. */
export const jobActionMutationKey: readonly string[] = [
  ...appQueryKey,
  "jobAction",
]

/** The development user's resumes; polled while any resume version is processing. */
export const resumesQueryOptions = queryOptions({
  queryKey: [...appQueryKey, "resumes"],
  queryFn: () => listResumes(),
  refetchInterval: (query) =>
    query.state.data?.some((resume) =>
      resume.versions.some((version) => version.status === "processing")
    )
      ? resumeProcessingPollMs
      : false,
})

export const jobListPageSize = 50

/** Root key of every job list read, in any folder, sort, scope, query and filters. */
export const jobListQueryKey = [...appQueryKey, "jobList"] as const

/** Which job list to read; query is the settled search text. */
export interface JobListParams {
  folder: Folder
  sort: JobListSort
  resumeId: string | undefined
  query: string
  filters: JobFilters
}

/**
 * Pages of one job list; the first page also reads its total and counts. `useJobList` polls it
 * while matches may appear. The first page turns the posted filter into instants as it reads, so
 * presets end at that moment; later pages reuse its instants, which their cursor is tied to.
 */
export function jobListQueryOptions({
  folder,
  sort,
  resumeId,
  query,
  filters,
}: JobListParams) {
  const search = encodeJobFilters(filters)
  return infiniteQueryOptions({
    queryKey: [
      ...jobListQueryKey,
      {
        folder: encodeFolder(folder),
        sort,
        resumeId: resumeId ?? null,
        query,
        posted: search.posted ?? null,
        sources: search.sources ?? null,
        countries: search.countries ?? null,
        excludedCountries: search.excludedCountries ?? null,
        workTypes: search.workTypes ?? null,
      },
    ],
    queryFn: ({ pageParam }) => {
      const posted = pageParam
        ? pageParam.posted
        : postedRange(filters.posted, new Date())
      const countries = countryFilter(filters)
      return listJobItems({
        data: {
          folder,
          sort,
          ...(resumeId !== undefined && { resumeId }),
          ...(query && { query }),
          ...(posted && { posted }),
          ...(filters.sources.length > 0 && { sources: [...filters.sources] }),
          ...(countries && { countries }),
          ...(filters.workTypes.length > 0 && {
            locationTypes: [...filters.workTypes],
          }),
          ...(pageParam && { cursor: pageParam.cursor }),
          limit: jobListPageSize,
          counts: pageParam === undefined,
        },
      }).then((page) => ({
        ...page,
        counts: page.counts && toJobListCounts(page.counts),
        posted,
      }))
    },
    initialPageParam: undefined as
      | { cursor: JobListCursor; posted: ReturnType<typeof postedRange> }
      | undefined,
    getNextPageParam: (page) =>
      page.next === null
        ? undefined
        : { cursor: page.next, posted: page.posted },
  })
}

/** Root key of open job reads. */
export const jobQueryKey = [...appQueryKey, "job"] as const

/**
 * The open job's row and pane facts, whichever version is inspected; null when not in the job
 * list. Consumers select their half.
 */
export function jobQueryOptions(jobId: string) {
  return queryOptions({
    queryKey: [...jobQueryKey, jobId],
    queryFn: () => getJobDetail({ data: { jobId } }),
    retry: false,
  })
}

/** Root key of open-job match reads; separate from job reads, whose cached rows job actions patch. */
export const jobMatchQueryKey = [...appQueryKey, "jobMatch"] as const

/** One version's match of the open job; null when absent. Processing matches are read again until settled. */
export function jobMatchQueryOptions(jobId: string, resumeVersionId: string) {
  return queryOptions({
    queryKey: [...jobMatchQueryKey, jobId, resumeVersionId],
    queryFn: () => getJobMatch({ data: { jobId, resumeVersionId } }),
    retry: false,
    refetchInterval: (query) =>
      query.state.data?.assessmentStatus === "processing"
        ? matchProcessingPollMs
        : false,
  })
}

/** How often a processing resume version is read again until it settles. */
const versionProcessingPollMs = 3_000

/**
 * One resume version with its lines once ready; null when absent. A ready version's text is
 * immutable, so it is never read again; a non-matchable version's editor refreshes it after a save.
 * Processing versions are polled until settled.
 */
export function resumeVersionQueryOptions(resumeVersionId: string) {
  return queryOptions({
    queryKey: [...appQueryKey, "resumeVersion", resumeVersionId],
    queryFn: () => getResumeVersion({ data: { resumeVersionId } }),
    retry: false,
    gcTime: Infinity,
    staleTime: (query) => (query.state.data?.status === "ready" ? Infinity : 0),
    refetchInterval: (query) =>
      query.state.data?.status === "processing"
        ? versionProcessingPollMs
        : false,
  })
}

/** Why a version cannot be exported; thrown by export calls, so failures are never cached. */
export type ResumeExportRefusal = Pick<
  ResumeNotExportable,
  "_tag" | "missingFields" | "unsupportedSections"
>

/** Root key of one version's previews; a non-matchable version's edit invalidates it. */
export const resumePreviewQueryKey = (resumeVersionId: string) => [
  ...appQueryKey,
  "resumePreview",
  resumeVersionId,
]

/**
 * A version's HTML preview in a template; cached for the session once rendered, failures thrown,
 * not cached.
 */
export function resumePreviewQueryOptions(
  resumeVersionId: string,
  template: ResumeTemplateId
) {
  return queryOptions({
    queryKey: [...resumePreviewQueryKey(resumeVersionId), template],
    queryFn: async () => {
      const result = await previewResumeVersion({
        data: { resumeVersionId, template },
      })
      if (result._tag === "ResumeNotExportable")
        throw result satisfies ResumeExportRefusal
      return { name: result.name, html: result.html }
    },
    retry: false,
    staleTime: Infinity,
    gcTime: Infinity,
  })
}
