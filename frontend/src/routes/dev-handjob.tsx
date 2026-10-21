import { createFileRoute } from "@tanstack/react-router"
import { jobsQueryOptions } from "#pages/dev-handjob/api/handjob.queries.ts"
import { resumeBucketsQueryOptions } from "#pages/dev-profile/api/profile.queries.ts"
import { DevHandjobPage } from "#pages/dev-handjob/dev-handjob-page"

export const Route = createFileRoute("/dev-handjob")({
  loader: async ({ context }) => {
    await Promise.all([
      context.queryClient.query(resumeBucketsQueryOptions),
      context.queryClient.query(jobsQueryOptions),
    ])
  },
  // The page shows one user's resumes and matches.
  headers: () => ({ "Cache-Control": "private, no-store" }),
  component: DevHandjobPage,
  head: () => ({
    meta: [{ title: "Dev handjob · Resume match" }],
  }),
})
