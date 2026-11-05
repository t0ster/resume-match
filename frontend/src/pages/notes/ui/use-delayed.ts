import { useEffect, useState } from "react"

/** How long activity lasts before it shows: the Loading badge, disabled looks and skeletons. */
export const NOTE_ACTIVITY_DELAY_MS = 300

/** Whether `on` has held for `NOTE_ACTIVITY_DELAY_MS`; false again as soon as it stops. */
export function useDelayed(on: boolean) {
  const [shown, setShown] = useState(false)
  useEffect(() => {
    if (!on) {
      setShown(false)
      return
    }
    const timer = setTimeout(() => setShown(true), NOTE_ACTIVITY_DELAY_MS)
    return () => clearTimeout(timer)
  }, [on])
  return on && shown
}
