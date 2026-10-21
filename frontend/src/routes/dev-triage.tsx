import { createFileRoute } from "@tanstack/react-router"
import { DevTriagePage } from "#pages/dev-triage/dev-triage-page"

export const Route = createFileRoute("/dev-triage")({
  // Sample data lives in the browser and dates render in the user's time zone.
  ssr: false,
  component: DevTriagePage,
  head: () => ({
    meta: [{ title: "Job triage · Resume match" }],
  }),
})
