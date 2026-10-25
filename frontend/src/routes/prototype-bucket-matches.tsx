import { createFileRoute } from "@tanstack/react-router"
import { BucketMatchesPrototypePage } from "#pages/prototype-bucket-matches/bucket-matches-prototype-page"

/** Throwaway bucket comparison route; never reads or mutates backend data. */
export const Route = createFileRoute("/prototype-bucket-matches")({
  ssr: false,
  component: BucketMatchesPrototypePage,
  head: () => ({
    meta: [{ title: "Bucket matches prototype · Resume match" }],
  }),
})
