import { queryOptions } from "@tanstack/react-query"
import { listImports } from "#pages/dev-ui/api/imports.functions.ts"

/** How often running import batches are read again until all complete or fail. */
const runningPollMs = 3_000

/** The development user's recent import batches. Polled while any batch is running. */
export const importsQueryOptions = queryOptions({
  queryKey: ["imports"],
  queryFn: () => listImports(),
  refetchInterval: (query) =>
    query.state.data?.some((batch) => batch.status === "running")
      ? runningPollMs
      : false,
})
