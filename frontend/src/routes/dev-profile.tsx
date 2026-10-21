import { createFileRoute } from "@tanstack/react-router"
import { resumesQueryOptions } from "#pages/dev-profile/api/profile.queries.ts"
import { DevProfilePage } from "#pages/dev-profile/dev-profile-page"

export const Route = createFileRoute("/dev-profile")({
  // Server-rendered HTML holds the resume list; the SSR Query integration hydrates it.
  loader: async ({ context }) => {
    await context.queryClient.query(resumesQueryOptions)
  },
  // The page shows one user's resumes.
  headers: () => ({ "Cache-Control": "private, no-store" }),
  component: DevProfilePage,
  head: () => ({
    meta: [{ title: "Dev profile · Resume match" }],
  }),
})
