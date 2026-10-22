import { createFileRoute } from "@tanstack/react-router"
import { jobsQueryOptions } from "#pages/dev-ui/api/handjob.queries.ts"
import { resumesQueryOptions } from "#pages/dev-profile/api/profile.queries.ts"
import { DevUiPage } from "#pages/dev-ui/dev-ui-page"

export const Route = createFileRoute("/dev-ui")({
  loader: async ({ context }) => {
    await Promise.all([
      context.queryClient.query(resumesQueryOptions),
      context.queryClient.query(jobsQueryOptions),
    ])
  },
  // The page shows one user's resumes and matches.
  headers: () => ({ "Cache-Control": "private, no-store" }),
  component: DevUiPage,
  head: () => ({
    meta: [{ title: "Dev UI · Resume match" }],
  }),
})
