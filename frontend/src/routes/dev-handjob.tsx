import { createFileRoute } from "@tanstack/react-router"
import { jobsQueryOptions } from "#features/handjob/api/handjob.queries"
import { resumesQueryOptions } from "#features/profile/api/profile.queries"
import { DevHandjobPage } from "#pages/dev-handjob/dev-handjob-page"

export const Route = createFileRoute("/dev-handjob")({
  loader: async ({ context }) => {
    await Promise.all([
      context.queryClient.query(resumesQueryOptions),
      context.queryClient.query(jobsQueryOptions),
    ])
  },
  // The page shows one user's resumes and screening results.
  headers: () => ({ "Cache-Control": "private, no-store" }),
  component: DevHandjobPage,
  head: () => ({
    meta: [{ title: "Dev handjob · Resume match" }],
  }),
})
