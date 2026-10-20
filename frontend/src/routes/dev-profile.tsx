import { createFileRoute } from "@tanstack/react-router"
import { DevProfilePage } from "@/pages/dev-profile/dev-profile-page"

export const Route = createFileRoute("/dev-profile")({
  component: DevProfilePage,
  head: () => ({
    meta: [{ title: "Dev profile · Resume match" }],
  }),
})
