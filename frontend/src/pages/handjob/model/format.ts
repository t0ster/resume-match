import type { JobSalary } from "./types"

const countryNames = new Intl.DisplayNames(["en"], { type: "region" })

const regionLabels: Partial<Record<string, string>> = {
  EUROPE: "Europe",
  EU: "EU",
  WORLDWIDE: "Worldwide",
}

export function countryLabel(code: string): string {
  return regionLabels[code] ?? countryNames.of(code) ?? code
}

const salaryPeriods: Record<JobSalary["period"], string> = {
  hour: "hr",
  month: "mo",
  year: "yr",
}

export function salaryLabel(salary: JobSalary): string {
  const format = new Intl.NumberFormat("en", {
    style: "currency",
    currency: salary.currency,
    maximumFractionDigits: 0,
  })
  return `${format.format(salary.min)}–${format.format(salary.max)} / ${salaryPeriods[salary.period]}`
}

/** Gmail-style date: time today, "Oct 9" this year, otherwise a full date. */
export function shortDate(iso: string, now: Date): string {
  const date = new Date(iso)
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

export function longDate(iso: string): string {
  return new Date(iso).toLocaleString("en", {
    dateStyle: "medium",
    timeStyle: "short",
  })
}
