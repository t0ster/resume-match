import { createFileRoute } from "@tanstack/react-router"
import {
  jobListQueryOptions,
  jobActionMutationKey,
  resumesQueryOptions,
} from "#pages/app/api/app.queries.ts"
import { AppPage } from "#pages/app/app-page"

/**
 * `?resume=<id>` selects the resume scope (absent: all resumes); `?job=<id>` is the open job;
 * `?version=<id>` is the open job's picked resume version (absent: the best one).
 * Blank values are ignored. The router parses search values as JSON, so a hand-typed numeric ID
 * such as `?resume=123` arrives as a number and is turned back into its string.
 */
function validateSearch(search: Record<string, unknown>): {
  resume?: string
  job?: string
  version?: string
} {
  return {
    resume: searchId(search.resume),
    job: searchId(search.job),
    version: searchId(search.version),
  }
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
  loaderDeps: ({ search }) => ({ resume: search.resume }),
  // Server-rendered HTML holds the resume listing and the first page of the Inbox. Failed reads
  // are not cached, so the page reads them again and shows the failure itself.
  loader: async ({ context: { queryClient }, deps }) => {
    await Promise.all([
      queryClient.query(resumesQueryOptions).catch(() => undefined),
      queryClient.isMutating({ mutationKey: jobActionMutationKey }) === 0 &&
        queryClient
          .fetchInfiniteQuery(
            jobListQueryOptions({
              folder: { kind: "inbox" },
              sort: "newest",
              resumeId: deps.resume,
              query: "",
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
