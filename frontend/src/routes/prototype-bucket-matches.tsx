import { createFileRoute } from "@tanstack/react-router"
import { BucketMatchesPrototypePage } from "#pages/prototype-bucket-matches/bucket-matches-prototype-page"
import type { PrototypeListVariant } from "#pages/prototype-bucket-matches/bucket-matches-prototype-data.ts"

/** Throwaway bucket comparison route; never reads or mutates backend data. */
export const Route = createFileRoute("/prototype-bucket-matches")({
  ssr: false,
  validateSearch: (
    search: Record<string, unknown>
  ): { variant: PrototypeListVariant } => ({
    variant:
      search.variant === "bucket" || search.variant === "views"
        ? search.variant
        : "user",
  }),
  component: BucketMatchesPrototypeRoute,
  head: () => ({
    meta: [{ title: "Bucket matches prototype · Resume match" }],
  }),
})

function BucketMatchesPrototypeRoute() {
  const { variant } = Route.useSearch()
  const navigate = Route.useNavigate()
  return (
    <BucketMatchesPrototypePage
      key={variant}
      variant={variant}
      onVariantChange={(next) =>
        void navigate({ search: { variant: next }, replace: true })
      }
    />
  )
}
