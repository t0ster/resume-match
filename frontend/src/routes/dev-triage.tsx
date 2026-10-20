import { createFileRoute } from "@tanstack/react-router"
import { HandjobPage } from "#pages/handjob/handjob-page"

export const Route = createFileRoute("/dev-triage")({
  // Sample data lives in the browser and dates render in the user's time zone.
  ssr: false,
  component: HandjobPage,
  head: () => ({
    meta: [{ title: "Job triage · Resume match" }],
  }),
})
