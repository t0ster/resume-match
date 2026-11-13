import { useState } from "react"
import { subDays } from "date-fns"
import { ListFilter, X } from "lucide-react"
import { Badge } from "#components/ui/badge"
import { Button } from "#components/ui/button"
import { Calendar } from "#components/ui/calendar"
import { Checkbox } from "#components/ui/checkbox"
import { Label } from "#components/ui/label"
import { Popover, PopoverContent, PopoverTrigger } from "#components/ui/popover"
import { RadioGroup, RadioGroupItem } from "#components/ui/radio-group"
import { Separator } from "#components/ui/separator"
import {
  activeFilterCount,
  dayOf,
  dayStart,
  jobSourceLabels,
  jobSources,
  noJobFilters,
  postedLabel,
  postedPresetLabels,
  postedPresets,
} from "../../model/job-filters"
import type {
  DayRange,
  JobFilters,
  PostedFilter,
  PostedPreset,
} from "../../model/job-filters"

type PostedChoice = "any" | PostedPreset | "days"

const postedChoices: ReadonlyArray<PostedChoice> = [
  "any",
  ...postedPresets,
  "days",
]

const postedChoiceLabel = (choice: PostedChoice) =>
  choice === "any"
    ? "Any time"
    : choice === "days"
      ? "Custom range…"
      : postedPresetLabels[choice]

/** The Filter button beside sort: a popover with posting date and sources; badge counts active groups. */
export function JobFilterButton({
  filters,
  onChange,
}: {
  filters: JobFilters
  onChange: (filters: JobFilters) => void
}) {
  const count = activeFilterCount(filters)
  const { posted } = filters
  const setPosted = (next: PostedFilter) =>
    onChange({ ...filters, posted: next })
  const choose = (choice: PostedChoice) => {
    if (choice === "any") setPosted({ kind: "any" })
    else if (choice !== "days") setPosted({ kind: "preset", preset: choice })
    // A new custom range starts as the past week, today included.
    else if (posted.kind !== "days") {
      const today = new Date()
      setPosted({
        kind: "days",
        days: { from: dayOf(subDays(today, 6)), to: dayOf(today) },
      })
    }
  }
  return (
    <Popover>
      <PopoverTrigger
        render={
          <Button
            variant={count > 0 ? "secondary" : "ghost"}
            size="sm"
            className="h-8 px-2 text-xs"
            aria-label={
              count > 0 ? `Filter jobs, ${count} active` : "Filter jobs"
            }
          />
        }
      >
        <ListFilter aria-hidden="true" />
        <span className="hidden xl:inline">Filter</span>
        {count > 0 && (
          <Badge className="h-4 min-w-4 px-1 text-[10px] tabular-nums">
            {count}
          </Badge>
        )}
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80 gap-3">
        <div className="flex items-center justify-between">
          <span className="text-sm font-semibold">Filter jobs</span>
          <Button
            variant="ghost"
            size="xs"
            disabled={count === 0}
            onClick={() => onChange(noJobFilters)}
          >
            Reset
          </Button>
        </div>
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-2 text-xs font-medium text-muted-foreground">
            Posted
          </legend>
          <RadioGroup<PostedChoice>
            value={posted.kind === "preset" ? posted.preset : posted.kind}
            className="gap-2.5"
            onValueChange={choose}
          >
            {postedChoices.map((choice) => (
              <Label key={choice} className="font-normal">
                <RadioGroupItem value={choice} />
                {postedChoiceLabel(choice)}
              </Label>
            ))}
          </RadioGroup>
          {posted.kind === "days" && (
            <PostedDaysCalendar
              days={posted.days}
              onChange={(days) => setPosted({ kind: "days", days })}
            />
          )}
        </fieldset>
        <Separator />
        <fieldset className="flex flex-col gap-2.5">
          <legend className="mb-2 text-xs font-medium text-muted-foreground">
            Source
          </legend>
          {jobSources.map((source) => (
            <Label key={source} className="font-normal">
              <Checkbox
                checked={filters.sources.includes(source)}
                onCheckedChange={(on) =>
                  onChange({
                    ...filters,
                    sources: jobSources.filter((other) =>
                      other === source ? on : filters.sources.includes(other)
                    ),
                  })
                }
              />
              {jobSourceLabels[source]}
            </Label>
          ))}
        </fieldset>
      </PopoverContent>
    </Popover>
  )
}

/**
 * Custom posted days up to today. A click on a complete range starts a new one: that day alone
 * applies at once, and the next click ends the range.
 */
function PostedDaysCalendar({
  days,
  onChange,
}: {
  days: DayRange
  onChange: (days: DayRange) => void
}) {
  const [start, setStart] = useState<Date>()
  return (
    <Calendar
      mode="range"
      resetOnSelect
      className="self-center"
      defaultMonth={dayStart(days.to)}
      selected={
        start
          ? { from: start, to: undefined }
          : { from: dayStart(days.from), to: dayStart(days.to) }
      }
      disabled={{ after: new Date() }}
      onSelect={(range) => {
        setStart(range?.to ? undefined : range?.from)
        if (range?.from)
          onChange({
            from: dayOf(range.from),
            to: dayOf(range.to ?? range.from),
          })
      }}
    />
  )
}

/** Removable chips for the active filters, with Clear all; nothing when none is active. */
export function ActiveFilterChips({
  filters,
  onChange,
}: {
  filters: JobFilters
  onChange: (filters: JobFilters) => void
}) {
  if (activeFilterCount(filters) === 0) return null
  return (
    <div className="flex shrink-0 flex-wrap items-center gap-1.5 border-b px-3 py-2">
      {filters.posted.kind !== "any" && (
        <FilterChip
          label={`Posted: ${postedLabel(filters.posted)}`}
          onRemove={() => onChange({ ...filters, posted: { kind: "any" } })}
        />
      )}
      {filters.sources.map((source) => (
        <FilterChip
          key={source}
          label={`Source: ${jobSourceLabels[source]}`}
          onRemove={() =>
            onChange({
              ...filters,
              sources: filters.sources.filter((other) => other !== source),
            })
          }
        />
      ))}
      <Button
        variant="link"
        size="xs"
        className="px-1 text-muted-foreground"
        onClick={() => onChange(noJobFilters)}
      >
        Clear all
      </Button>
    </div>
  )
}

function FilterChip({
  label,
  onRemove,
}: {
  label: string
  onRemove: () => void
}) {
  return (
    <Badge variant="secondary" className="h-6 gap-1 pr-0.5 pl-2.5">
      {label}
      <Button
        variant="ghost"
        size="icon-xs"
        className="size-5"
        aria-label={`Remove filter ${label}`}
        onClick={onRemove}
      >
        <X aria-hidden="true" />
      </Button>
    </Badge>
  )
}
