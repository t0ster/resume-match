import { createFileRoute } from "@tanstack/react-router"
import {
  jobListQueryOptions,
  jobActionMutationKey,
  resumesQueryOptions,
} from "#pages/app/api/app.queries.ts"
import { AppPage } from "#pages/app/app-page"

/**
 * `?resume=<id>` selects the resume scope; absent means all resumes; blank values are ignored. The router
 * parses search values as JSON, so a hand-typed numeric ID such as `?resume=123` arrives as a
 * number and is turned back into its string.
 */
function validateSearch(search: Record<string, unknown>): {
  resume?: string
  metricHelp?: "A" | "B" | "C"
} {
  const { resume, metricHelp } = search
  const id =
    typeof resume === "string"
      ? resume
      : typeof resume === "number" || typeof resume === "boolean"
        ? String(resume)
        : undefined
  return {
    ...(id !== undefined && /\S/.test(id) && { resume: id }),
    // PROTOTYPE: Match strip help affordances; absent keeps the real (?) button.
    ...((metricHelp === "A" || metricHelp === "B" || metricHelp === "C") && {
      metricHelp,
    }),
  }
}

export const Route = createFileRoute("/")({
  validateSearch,
  // Server-rendered HTML holds the resume listing and the job list. Failed reads are not
  // cached, so the page reads them again and shows the failure itself.
  loader: async ({ context: { queryClient } }) => {
    await Promise.all([
      queryClient.query(resumesQueryOptions).catch(() => undefined),
      queryClient.isMutating({ mutationKey: jobActionMutationKey }) === 0 &&
        queryClient.query(jobListQueryOptions).catch(() => undefined),
    ])
  },
  // The page shows one user's resumes and job list.
  headers: () => ({ "Cache-Control": "private, no-store" }),
  component: AppPage,
  head: () => ({
    meta: [{ title: "Job triage · Resume match" }],
  }),
})
