import { createContext, useContext } from "react"
import type { SavedLabel } from "../model/types"

/** One page-level label read feeds sidebar, chips and menus without per-row subscriptions. */
export const LabelCatalog = createContext<
  ReadonlyArray<SavedLabel> | undefined
>(undefined)

/** Returns the profile's saved labels, shared by every resume scope. */
export function useLabelCatalog(): ReadonlyArray<SavedLabel> {
  return useContext(LabelCatalog) ?? []
}
