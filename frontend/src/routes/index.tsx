import { createFileRoute } from "@tanstack/react-router"
import {
  jobListQueryOptions,
  jobActionMutationKey,
  resumesQueryOptions,
} from "#pages/app/api/app.queries.ts"
import { AppPage } from "#pages/app/app-page"
import { selectResume } from "#pages/app/model/resume-selection.ts"

/**
 * `?resume=<id>` selects the resume whose job list is shown; blank values are ignored. The router
 * parses search values as JSON, so a hand-typed numeric ID such as `?resume=123` arrives as a
 * number and is turned back into its string.
 */
function validateSearch(search: Record<string, unknown>): { resume?: string } {
  const { resume } = search
  const id =
    typeof resume === "string"
      ? resume
      : typeof resume === "number" || typeof resume === "boolean"
        ? String(resume)
        : undefined
  return id !== undefined && /\S/.test(id) ? { resume: id } : {}
}

export const Route = createFileRoute("/")({
  validateSearch,
  loaderDeps: ({ search }) => ({ resume: search.resume }),
  // Server-rendered HTML holds the resume listing and the selected job list. Failed reads are not
  // cached, so the page reads them again and shows the failure itself.
  loader: async ({ context: { queryClient }, deps }) => {
    const resumes = await queryClient
      .query(resumesQueryOptions)
      .catch(() => undefined)
    if (!resumes) return
    const selection = selectResume(resumes, deps.resume)
    if (
      selection.kind === "resume" &&
      selection.resume.status === "ready" &&
      queryClient.isMutating({
        mutationKey: jobActionMutationKey(selection.resume.id),
      }) === 0
    ) {
      await queryClient
        .query(jobListQueryOptions(selection.resume.id))
        .catch(() => undefined)
    }
  },
  // The page shows one user's resumes and job lists.
  headers: () => ({ "Cache-Control": "private, no-store" }),
  component: AppPage,
  head: () => ({
    meta: [{ title: "Job triage · Resume match" }],
  }),
})
