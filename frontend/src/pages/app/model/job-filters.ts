import { addDays, format, isMatch, parse } from "date-fns"
import { jobSourceSchema } from "@repo/backend/job-scraper/schema"
import type { JobSource } from "@repo/backend/job-scraper/schema"
import type {
  countryFilterSchema,
  postedRangeSchema,
} from "@repo/backend/job-list/schema"
import { countryLabel } from "./format"

/** Every job source, in the backend's order. */
export const jobSources = jobSourceSchema.literals

export const jobSourceLabels: Record<JobSource, string> = {
  djinni: "Djinni",
  builtin: "Built In",
  indeed: "Indeed",
}

/**
 * Country filter places: "EU", "EUROPE" and "WORLDWIDE", then the countries jobs listed as
 * candidate countries when this list was written, by name.
 */
export const countryFilterOptions = [
  { code: "EU", name: "European Union" },
  { code: "EUROPE", name: "Europe" },
  { code: "WORLDWIDE", name: "Worldwide" },
  ..."AL AM AR AT BE BG BO BR BY CA CH CL CO CY CZ DE DK DM DO EC EE EG ES FI FR GB GE GI GR GY HR HU ID IE IL IN IS IT LT LU LV MD ME MK MT MX MZ NL NO PE PK PL PT PY RO RS SE SI SK SR TR UA US UY UZ ZA"
    .split(" ")
    .map((code) => ({ code, name: countryLabel(code) }))
    .sort((a, b) => a.name.localeCompare(b.name, "en")),
]

export type CountryFilterOption = (typeof countryFilterOptions)[number]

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
  /** Places a job must be open to, any of them; empty: any. In `countryFilterOptions` order. */
  countries: ReadonlyArray<string>
  /** Places a job must not list; empty: none. In `countryFilterOptions` order. */
  excludedCountries: ReadonlyArray<string>
}

export const noJobFilters: JobFilters = {
  posted: { kind: "any" },
  sources: [],
  countries: [],
  excludedCountries: [],
}

const dayFormat = "yyyy-MM-dd"

/** A `yyyy-MM-dd` calendar day as local midnight. */
export const dayStart = (day: string) => parse(day, dayFormat, new Date())

/** A date's local calendar day as `yyyy-MM-dd`. */
export const dayOf = (date: Date) => format(date, dayFormat)

/**
 * URL form: `?posted=7d` or `?posted=2026-11-01~2026-11-10`; `?sources=djinni,indeed`;
 * `?countries=EU,UA`; `?excludedCountries=US`.
 */
export interface JobFiltersSearch {
  posted?: string
  sources?: string
  countries?: string
  excludedCountries?: string
}

export function decodeJobFilters(search: JobFiltersSearch): JobFilters {
  return {
    posted: decodePosted(search.posted),
    sources: decodeSources(search.sources),
    countries: decodeCountries(search.countries),
    excludedCountries: decodeCountries(search.excludedCountries),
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

function decodeCountries(value: string | undefined): Array<string> {
  const picked = new Set(value?.split(","))
  return countryFilterOptions
    .filter(({ code }) => picked.has(code))
    .map(({ code }) => code)
}

/** Canonical URL form; absent keys for inactive filters. */
export function encodeJobFilters({
  posted,
  sources,
  countries,
  excludedCountries,
}: JobFilters): JobFiltersSearch {
  return {
    posted:
      posted.kind === "any"
        ? undefined
        : posted.kind === "preset"
          ? posted.preset
          : `${posted.days.from}~${posted.days.to}`,
    sources: sources.length === 0 ? undefined : sources.join(","),
    countries: countries.length === 0 ? undefined : countries.join(","),
    excludedCountries:
      excludedCountries.length === 0 ? undefined : excludedCountries.join(","),
  }
}

/** Active filter groups: posted, sources, countries and excluded countries count once each. */
export function activeFilterCount({
  posted,
  sources,
  countries,
  excludedCountries,
}: JobFilters): number {
  return (
    (posted.kind === "any" ? 0 : 1) +
    (sources.length > 0 ? 1 : 0) +
    (countries.length > 0 ? 1 : 0) +
    (excludedCountries.length > 0 ? 1 : 0)
  )
}

/** The `listJobEntries` country filter; undefined when no country is picked. */
export function countryFilter({
  countries,
  excludedCountries,
}: JobFilters): (typeof countryFilterSchema)["Encoded"] | undefined {
  return countries.length === 0 && excludedCountries.length === 0
    ? undefined
    : {
        ...(countries.length > 0 && { include: [...countries] }),
        ...(excludedCountries.length > 0 && {
          exclude: [...excludedCountries],
        }),
      }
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

/** A country filter place's name, e.g. "European Union" for "EU". */
export function countryFilterLabel(code: string): string {
  return (
    countryFilterOptions.find((option) => option.code === code)?.name ?? code
  )
}
