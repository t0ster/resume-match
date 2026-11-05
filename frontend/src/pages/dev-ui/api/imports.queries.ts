import { queryOptions } from "@tanstack/react-query"
import { listImports } from "#pages/dev-ui/api/imports.functions.ts"

/** How often import batches with pending URLs are read again until all complete. */
const runningPollMs = 3_000

/** The development user's recent import batches. Polled while any URL is pending. */
export const importsQueryOptions = queryOptions({
  queryKey: ["imports"],
  queryFn: () => listImports(),
  refetchInterval: (query) =>
    query.state.data?.some((batch) =>
      batch.urls.some((outcome) => outcome.status === "pending")
    )
      ? runningPollMs
      : false,
})
