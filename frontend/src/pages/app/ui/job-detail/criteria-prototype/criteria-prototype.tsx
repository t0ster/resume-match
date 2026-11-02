// PROTOTYPE: compare B/C/D/E on feat/criteria-ui; absent ?criteria keeps Current.
import { useSearch } from "@tanstack/react-router"
import type { JobDetail } from "../../../model/types"
import { CriteriaSection } from "../criteria-section"
import { VariantB } from "./variant-b"
import { VariantC } from "./variant-c"
import { VariantD } from "./variant-d"
import { VariantE } from "./variant-e"
import { CriteriaPrototypeSwitcher } from "./criteria-switcher"

const variants = { B: VariantB, C: VariantC, D: VariantD, E: VariantE }

/** Keeps the scorecard prototype on the existing job detail with real match data. */
export function CriteriaPrototype({ detail }: { detail: JobDetail }) {
  const { criteria } = useSearch({ from: "/" })
  if (
    !criteria ||
    detail.matchStatus !== "ready" ||
    detail.criteria.length === 0
  )
    return <CriteriaSection detail={detail} />

  const Variant = variants[criteria]
  return (
    <section aria-labelledby="criteria-heading" className="space-y-4">
      <h3 id="criteria-heading" className="text-sm font-semibold">
        Criteria
      </h3>
      <Variant key={criteria} criteria={detail.criteria} />
      {import.meta.env.DEV && <CriteriaPrototypeSwitcher current={criteria} />}
    </section>
  )
}
