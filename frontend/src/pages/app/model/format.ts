import { DateTime } from "effect"

import type { JobSalary } from "./types"

const countryNames = new Intl.DisplayNames(["en"], { type: "region" })
const regionLabels: Partial<Record<string, string>> = {
  EUROPE: "Europe",
  EU: "EU",
  WORLDWIDE: "Worldwide",
}

/** Candidate country or region code as a readable posting fact. */
export function countryLabel(code: string): string {
  return regionLabels[code] ?? countryNames.of(code) ?? code
}

/** One published salary range. */
type SalaryRange = Extract<JobSalary, ReadonlyArray<unknown>>[number]

const salaryPeriods: Record<SalaryRange["period"], string> = {
  hour: "hr",
  day: "day",
  week: "wk",
  month: "mo",
  year: "yr",
}

/**
 * The list row's salary: one range, e.g. "$6,000–$7,500 / mo", "N location-specific pay ranges"
 * for several, or a source level, e.g. "Salary level 3 of 4".
 */
export function salaryLabel(salary: JobSalary): string {
  if ("level" in salary)
    return `Salary level ${salary.level} of ${salary.maxLevel}`
  return salary.length === 1
    ? salaryRangeLabel(salary[0])
    : `${salary.length} location-specific pay ranges`
}

/** Each range with its location, e.g. "Germany: €90,100–€152,500 / yr"; a level as one line. */
export function salaryLines(salary: JobSalary): Array<string> {
  if ("level" in salary) return [salaryLabel(salary)]
  return salary.map((range) =>
    range.location === undefined
      ? salaryRangeLabel(range)
      : `${range.location}: ${salaryRangeLabel(range)}`
  )
}

/** A range; plain numbers when its currency is unknown. */
function salaryRangeLabel(range: SalaryRange): string {
  const format = new Intl.NumberFormat(
    "en",
    range.currency === undefined
      ? { maximumFractionDigits: 0 }
      : {
          style: "currency",
          currency: range.currency,
          maximumFractionDigits: 0,
        }
  )
  const label = `${format.format(range.min)}–${format.format(range.max)} / ${salaryPeriods[range.period]}`
  return range.consideredMax === undefined
    ? label
    : `${label}, up to ${format.format(range.consideredMax)}`
}

const utcDateFormat = new Intl.DateTimeFormat("en", {
  dateStyle: "medium",
  timeZone: "UTC",
})

/** e.g. "Oct 14, 2026" in UTC; identical on server and client. */
export function utcDate(dateTime: DateTime.Utc): string {
  return utcDateFormat.format(DateTime.toDate(dateTime))
}

/**
 * Gmail-style date in the reader's time zone: time today, "Oct 9" this year, otherwise a full
 * date. Without `now` (server render and hydration), the UTC date.
 */
export function shortDate(dateTime: DateTime.Utc, now: Date | null): string {
  if (!now) return utcDate(dateTime)
  const date = DateTime.toDate(dateTime)
  if (date.toDateString() === now.toDateString())
    return date.toLocaleTimeString("en", { hour: "numeric", minute: "2-digit" })
  if (date.getFullYear() === now.getFullYear())
    return date.toLocaleDateString("en", { month: "short", day: "numeric" })
  return date.toLocaleDateString("en", {
    year: "numeric",
    month: "short",
    day: "numeric",
  })
}

/** Date and time in the reader's time zone; render only on the client. */
export function longDate(dateTime: DateTime.Utc): string {
  return DateTime.toDate(dateTime).toLocaleString("en", {
    dateStyle: "medium",
    timeStyle: "short",
  })
}

/** "2026-10" as "October 2026". */
export function monthLabel(yearMonth: string): string {
  return new Date(`${yearMonth}-01T00:00:00Z`).toLocaleDateString("en", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  })
}
