// PROTOTYPE: throwaway, see branch prototype/criteria-ui
// B · Scorecard table is the iteration baseline; absent ?criteria keeps Current.
import { useSearch } from "@tanstack/react-router"
import type { JobDetail } from "../../../model/types"
import { CriteriaSection } from "../criteria-section"
import { VariantB } from "./variant-b"

/** Keeps the scorecard prototype on the existing job detail with real match data. */
export function CriteriaPrototype({ detail }: { detail: JobDetail }) {
  const { criteria } = useSearch({ from: "/" })
  if (
    criteria !== "B" ||
    detail.matchStatus !== "ready" ||
    detail.criteria.length === 0
  )
    return <CriteriaSection detail={detail} />

  return (
    <section aria-labelledby="criteria-heading" className="space-y-4">
      <h3 id="criteria-heading" className="text-sm font-semibold">
        Criteria
      </h3>
      <VariantB criteria={detail.criteria} />
    </section>
  )
}
