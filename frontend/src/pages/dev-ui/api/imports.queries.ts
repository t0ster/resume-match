import { infiniteQueryOptions, queryOptions } from "@tanstack/react-query"
import type { ImportSummary } from "@repo/backend/pipeline/schema"
import {
  listImportPages,
  listImports,
} from "#pages/dev-ui/api/imports.functions.ts"

/** How often running imports, and their open page lists, are read again. */
export const runningPollMs = 3_000

/** Root key of import queries. */
export const importsQueryKey = ["imports"] as const

/** The development user's newest imports. Polled while any is running. */
export const importsQueryOptions = queryOptions({
  queryKey: importsQueryKey,
  queryFn: () => listImports(),
  refetchInterval: (query) =>
    query.state.data?.some((summary) => summary.status === "running")
      ? runningPollMs
      : false,
})

/** Pages found from one seed of an import, in discovery order. */
export function importPagesQueryOptions(
  importId: ImportSummary["importId"],
  seedKey: string
) {
  return infiniteQueryOptions({
    queryKey: [...importsQueryKey, importId, "pages", seedKey],
    queryFn: ({ pageParam }) =>
      listImportPages({
        data: {
          importId,
          seedKey,
          ...(pageParam !== undefined && { cursor: pageParam }),
        },
      }),
    initialPageParam: undefined as number | undefined,
    getNextPageParam: (page) => page.next ?? undefined,
  })
}
