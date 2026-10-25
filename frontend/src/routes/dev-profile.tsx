import { createFileRoute } from "@tanstack/react-router"
import {
  profileQueryOptions,
  resumesQueryOptions,
} from "#pages/dev-profile/api/profile.queries.ts"
import { DevProfilePage } from "#pages/dev-profile/dev-profile-page"

export const Route = createFileRoute("/dev-profile")({
  // Server-rendered HTML holds the preferences and resume list; the SSR Query integration hydrates them.
  loader: async ({ context }) => {
    await Promise.all([
      context.queryClient.query(profileQueryOptions),
      context.queryClient.query(resumesQueryOptions),
    ])
  },
  // The page shows one user's resumes.
  headers: () => ({ "Cache-Control": "private, no-store" }),
  component: DevProfilePage,
  head: () => ({
    meta: [{ title: "Dev profile · Resume match" }],
  }),
})
