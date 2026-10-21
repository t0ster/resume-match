import { createFileRoute } from "@tanstack/react-router"
import { candidatesQueryOptions } from "#pages/dev-profile/api/profile.queries.ts"
import { DevProfilePage } from "#pages/dev-profile/dev-profile-page"

export const Route = createFileRoute("/dev-profile")({
  // Server-rendered HTML holds the candidate list; the SSR Query integration hydrates it.
  loader: async ({ context }) => {
    await context.queryClient.query(candidatesQueryOptions)
  },
  // The page shows one user's candidates.
  headers: () => ({ "Cache-Control": "private, no-store" }),
  component: DevProfilePage,
  head: () => ({
    meta: [{ title: "Dev profile · Resume match" }],
  }),
})
