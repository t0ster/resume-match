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

const salaryPeriods: Record<
  Extract<JobSalary, { period: unknown }>["period"],
  string
> = {
  hour: "hr",
  day: "day",
  week: "wk",
  month: "mo",
  year: "yr",
}

/** A range, e.g. "$6,000–$7,500 / mo", or a source level, e.g. "Salary level 3 of 4". */
export function salaryLabel(salary: JobSalary): string {
  if ("level" in salary)
    return `Salary level ${salary.level} of ${salary.maxLevel}`
  const format = new Intl.NumberFormat("en", {
    style: "currency",
    currency: salary.currency,
    maximumFractionDigits: 0,
  })
  const range = `${format.format(salary.min)}–${format.format(salary.max)} / ${salaryPeriods[salary.period]}`
  return salary.consideredMax === undefined
    ? range
    : `${range}, up to ${format.format(salary.consideredMax)}`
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
