import { useSyncExternalStore } from "react"

const minuteMs = 60_000

function subscribe(onChange: () => void) {
  const timer = setInterval(onChange, minuteMs)
  return () => clearInterval(timer)
}

/** Current minute; stable between renders within it. */
const currentMinute = () => Math.floor(Date.now() / minuteMs)

/**
 * The current time to the minute, or null during server render and hydration so relative dates
 * never differ between server and client.
 */
export function useNow(): Date | null {
  const minute = useSyncExternalStore(subscribe, currentMinute, () => null)
  return minute === null ? null : new Date(minute * minuteMs)
}
