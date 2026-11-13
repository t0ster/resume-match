import { addDays, format, isMatch, parse } from "date-fns"
import { jobSourceSchema } from "@repo/backend/job-scraper/schema"
import type { JobSource } from "@repo/backend/job-scraper/schema"
import type { postedRangeSchema } from "@repo/backend/job-list/schema"

/** Every job source, in the backend's order. */
export const jobSources = jobSourceSchema.literals

export const jobSourceLabels: Record<JobSource, string> = {
  djinni: "Djinni",
  builtin: "Built In",
  indeed: "Indeed",
}

/** Posting-date presets, each a rolling window ending now. */
export const postedPresets = ["24h", "3d", "7d", "30d"] as const
export type PostedPreset = (typeof postedPresets)[number]

const presetHours: Record<PostedPreset, number> = {
  "24h": 24,
  "3d": 3 * 24,
  "7d": 7 * 24,
  "30d": 30 * 24,
}

export const postedPresetLabels: Record<PostedPreset, string> = {
  "24h": "Past 24 hours",
  "3d": "Past 3 days",
  "7d": "Past 7 days",
  "30d": "Past 30 days",
}

/** Calendar days as `yyyy-MM-dd`, both inclusive, in the user's time zone; `from` ≤ `to`. */
export interface DayRange {
  from: string
  to: string
}

/** Jobs' posting dates: any, a rolling preset, or a custom range of calendar days. */
export type PostedFilter =
  | { kind: "any" }
  | { kind: "preset"; preset: PostedPreset }
  | { kind: "days"; days: DayRange }

/** Job list filters beyond folder, scope and search. */
export interface JobFilters {
  posted: PostedFilter
  /** Empty: every source; otherwise in `jobSources` order. */
  sources: ReadonlyArray<JobSource>
}

export const noJobFilters: JobFilters = {
  posted: { kind: "any" },
  sources: [],
}

const dayFormat = "yyyy-MM-dd"

/** A `yyyy-MM-dd` calendar day as local midnight. */
export const dayStart = (day: string) => parse(day, dayFormat, new Date())

/** A date's local calendar day as `yyyy-MM-dd`. */
export const dayOf = (date: Date) => format(date, dayFormat)

/** URL form: `?posted=7d` or `?posted=2026-11-01~2026-11-10`; `?sources=djinni,indeed`. */
export interface JobFiltersSearch {
  posted?: string
  sources?: string
}

export function decodeJobFilters(search: JobFiltersSearch): JobFilters {
  return {
    posted: decodePosted(search.posted),
    sources: decodeSources(search.sources),
  }
}

function decodePosted(value: string | undefined): PostedFilter {
  const preset = postedPresets.find((key) => key === value)
  if (preset) return { kind: "preset", preset }
  const [from = "", to = "", ...rest] = value?.split("~") ?? []
  return rest.length === 0 &&
    isMatch(from, dayFormat) &&
    isMatch(to, dayFormat) &&
    from <= to
    ? { kind: "days", days: { from, to } }
    : { kind: "any" }
}

function decodeSources(value: string | undefined): Array<JobSource> {
  const picked = new Set(value?.split(","))
  return jobSources.filter((source) => picked.has(source))
}

/** Canonical URL form; absent keys for inactive filters. */
export function encodeJobFilters({
  posted,
  sources,
}: JobFilters): JobFiltersSearch {
  return {
    posted:
      posted.kind === "any"
        ? undefined
        : posted.kind === "preset"
          ? posted.preset
          : `${posted.days.from}~${posted.days.to}`,
    sources: sources.length === 0 ? undefined : sources.join(","),
  }
}

/** Active filter groups: posted counts once, sources once. */
export function activeFilterCount({ posted, sources }: JobFilters): number {
  return (posted.kind === "any" ? 0 : 1) + (sources.length > 0 ? 1 : 0)
}

export function postedLabel(posted: PostedFilter): string {
  switch (posted.kind) {
    case "any":
      return "Any time"
    case "preset":
      return postedPresetLabels[posted.preset]
    case "days": {
      const { from, to } = posted.days
      const thisYear = new Date().getFullYear()
      const day = (value: string) => {
        const date = dayStart(value)
        return format(
          date,
          date.getFullYear() === thisYear ? "MMM d" : "MMM d, yyyy"
        )
      }
      return from === to ? day(from) : `${day(from)} – ${day(to)}`
    }
  }
}

/**
 * The half-open instant range `listJobEntries` reads: presets end now, unbounded; custom days run
 * from the first day's local midnight to the midnight after the last day.
 */
export function postedRange(
  posted: PostedFilter,
  now: Date
): (typeof postedRangeSchema)["Encoded"] | undefined {
  switch (posted.kind) {
    case "any":
      return undefined
    case "preset":
      return {
        from: new Date(
          now.getTime() - presetHours[posted.preset] * 3_600_000
        ).toISOString(),
      }
    case "days":
      return {
        from: dayStart(posted.days.from).toISOString(),
        to: addDays(dayStart(posted.days.to), 1).toISOString(),
      }
  }
}
