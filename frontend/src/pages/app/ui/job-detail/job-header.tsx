import { DateTime } from "effect"
import { Fragment } from "react"
import {
  Banknote,
  BriefcaseBusiness,
  CalendarDays,
  ChevronDown,
  ExternalLink,
  Globe,
  MapPin,
  WifiOff,
} from "lucide-react"
import { buttonVariants } from "#components/ui/button"
import {
  Popover,
  PopoverContent,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
} from "#components/ui/popover"
import { employmentTypeLabels, locationTypeLabels } from "../../model/display"
import {
  countryLabel,
  longDate,
  salaryLabel,
  salaryRangeLabel,
  type SalaryRange,
  utcDate,
} from "../../model/format"
import type { JobDetailFacts, JobListItem } from "../../model/types"
import { JobLabelChips } from "../shared/label-chip"

/** Row facts render immediately; detail facts and source link appear after the pane read. */
export function JobHeader({
  item,
  detail,
  titleId,
}: {
  item: JobListItem
  detail: JobDetailFacts | undefined
  titleId: string
}) {
  return (
    <header className="space-y-4">
      <div className="flex items-start gap-4">
        <CompanyMark company={item.company} />
        <div className="min-w-0 flex-1">
          <h2
            id={titleId}
            className="text-xl leading-tight font-semibold text-balance"
          >
            {item.title}
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">{item.company}</p>
        </div>
        {detail && (
          <a
            href={detail.url.href}
            target="_blank"
            rel="noreferrer noopener"
            className={buttonVariants({
              variant: "outline",
              size: "xs",
              className: "shrink-0",
            })}
          >
            Posting on {detail.url.hostname.replace(/^www\./, "")}{" "}
            <ExternalLink aria-hidden="true" data-icon="inline-end" />
          </a>
        )}
      </div>

      {item.labelIds.length > 0 && (
        <div className="flex flex-wrap gap-1">
          <JobLabelChips labelIds={item.labelIds} />
        </div>
      )}
      {item.offline && (
        <p className="flex items-center gap-2 bg-red-500/10 px-3 py-2 text-sm text-red-700">
          <WifiOff aria-hidden="true" className="size-4" />
          {detail
            ? `This posting was no longer active on ${longDate(detail.lastFetchedAt)}.`
            : "This posting is no longer active."}
        </p>
      )}

      <dl className="flex flex-wrap gap-x-5 gap-y-2 text-sm text-muted-foreground">
        {item.locationTypes.length > 0 && (
          <Fact icon={<MapPin />} term="Work arrangement">
            {item.locationTypes
              .map((type) => locationTypeLabels[type])
              .join(", ")}
          </Fact>
        )}
        {item.salary && (
          <Fact icon={<Banknote />} term="Salary">
            {!("level" in item.salary) && item.salary.length > 1 ? (
              <SalaryRanges ranges={item.salary} />
            ) : (
              <span className="whitespace-nowrap tabular-nums">
                {salaryLabel(item.salary)}
              </span>
            )}
          </Fact>
        )}
        {detail?.employmentType && (
          <Fact icon={<BriefcaseBusiness />} term="Employment">
            {employmentTypeLabels[detail.employmentType]}
          </Fact>
        )}
        {detail && detail.candidateCountries.length > 0 && (
          <Fact icon={<Globe />} term="Candidates from">
            {detail.candidateCountries.map(countryLabel).join(", ")}
          </Fact>
        )}
        <Fact icon={<CalendarDays />} term="Posted">
          <time dateTime={DateTime.formatIso(item.datePosted)}>
            {utcDate(item.datePosted)}
          </time>
        </Fact>
      </dl>
    </header>
  )
}

/**
 * Several ranges as one fact, labelled like the list row (e.g. "€90,100–€152,500 / yr +2"),
 * opening each location's range.
 */
function SalaryRanges({
  ranges,
}: {
  ranges: readonly [SalaryRange, ...SalaryRange[]]
}) {
  return (
    <Popover>
      <PopoverTrigger
        aria-label={`Salary: ${salaryRangeLabel(ranges[0])}, show all ${ranges.length} ranges`}
        className="inline-flex items-center gap-0.5 rounded-sm whitespace-nowrap underline decoration-dotted underline-offset-4 outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50"
      >
        {salaryLabel(ranges)}
        <ChevronDown aria-hidden="true" className="size-3.5" />
      </PopoverTrigger>
      <PopoverContent
        align="start"
        className="w-auto max-w-[calc(100vw-2rem)] gap-2"
      >
        <PopoverHeader>
          <PopoverTitle>Salary</PopoverTitle>
        </PopoverHeader>
        <dl className="grid grid-cols-[auto_auto] gap-x-4 gap-y-1 tabular-nums">
          {ranges.map((range, index) => (
            <Fragment key={index}>
              <dt className="text-muted-foreground">
                {range.location ?? "Location unspecified"}
              </dt>
              <dd>{salaryRangeLabel(range)}</dd>
            </Fragment>
          ))}
        </dl>
      </PopoverContent>
    </Popover>
  )
}

function Fact({
  icon,
  term,
  children,
}: {
  icon: React.ReactNode
  term: string
  children: React.ReactNode
}) {
  return (
    <div className="flex items-center gap-1.5">
      <dt className="flex items-center [&_svg]:size-3.5">
        <span aria-hidden="true">{icon}</span>
        <span className="sr-only">{term}</span>
      </dt>
      <dd className="text-foreground/80">{children}</dd>
    </div>
  )
}

/** Initials tile standing in for a company logo. */
function CompanyMark({ company }: { company: string }) {
  const initials = company
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => word.at(0)?.toUpperCase())
    .join("")
  return (
    <span
      aria-hidden="true"
      className="flex size-11 shrink-0 items-center justify-center rounded-lg bg-foreground text-sm font-semibold text-background"
    >
      {initials}
    </span>
  )
}
