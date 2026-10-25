import { createFileRoute } from "@tanstack/react-router"
import { ResumeMatchesPrototypePage } from "#pages/prototype-bucket-matches/resume-matches-prototype-page"

/** Throwaway bucket comparison route; never reads or mutates backend data. */
export const Route = createFileRoute("/prototype-bucket-matches")({
  ssr: false,
  component: ResumeMatchesPrototypePage,
  head: () => ({
    meta: [{ title: "Resume versions prototype · Resume match" }],
  }),
})
