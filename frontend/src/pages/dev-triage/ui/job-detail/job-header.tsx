import { DateTime } from "effect"
import {
  Banknote,
  BriefcaseBusiness,
  CalendarDays,
  ExternalLink,
  Globe,
  MapPin,
  WifiOff,
} from "lucide-react"
import { buttonVariants } from "#components/ui/button"
import { employmentTypeLabels, locationTypeLabels } from "../../model/display"
import { countryLabel, longDate, salaryLabel } from "../../model/format"
import type { Job, Label } from "../../model/types"
import { LabelChip } from "../shared/label-chip"

/** Job title, company, posting link, facts and the triage's labels. */
export function JobHeader({
  job,
  labels,
  titleId,
}: {
  job: Job
  /** The triage's labels, in display order. */
  labels: Array<Label>
  titleId: string
}) {
  return (
    <header className="space-y-4">
      <div className="flex items-start gap-4">
        <CompanyMark company={job.company} />
        <div className="min-w-0 flex-1">
          <h2
            id={titleId}
            className="text-xl leading-tight font-semibold text-balance"
          >
            {job.title}
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">{job.company}</p>
        </div>
        <a
          href={job.url}
          target="_blank"
          rel="noreferrer noopener"
          className={buttonVariants({
            variant: "outline",
            size: "xs",
            className: "shrink-0",
          })}
        >
          Posting
          <ExternalLink data-icon="inline-end" aria-hidden="true" />
        </a>
      </div>

      {job.offline && (
        <p className="flex items-center gap-2 bg-red-500/10 px-3 py-2 text-sm text-red-700">
          <WifiOff aria-hidden="true" className="size-4" />
          This posting was no longer active on {longDate(job.lastFetchedAt)}.
        </p>
      )}

      <dl className="flex flex-wrap gap-x-5 gap-y-2 text-sm text-muted-foreground">
        {job.locationTypes.length > 0 && (
          <Fact icon={<MapPin />} term="Work arrangement">
            {job.locationTypes
              .map((type) => locationTypeLabels[type])
              .join(", ")}
          </Fact>
        )}
        {job.employmentType && (
          <Fact icon={<BriefcaseBusiness />} term="Employment">
            {employmentTypeLabels[job.employmentType]}
          </Fact>
        )}
        {job.candidateCountries.length > 0 && (
          <Fact icon={<Globe />} term="Candidates from">
            {job.candidateCountries.map(countryLabel).join(", ")}
          </Fact>
        )}
        {job.salary && (
          <Fact icon={<Banknote />} term="Salary">
            <span className="tabular-nums">{salaryLabel(job.salary)}</span>
          </Fact>
        )}
        <Fact icon={<CalendarDays />} term="Posted">
          <time dateTime={DateTime.formatIso(job.datePosted)}>
            {longDate(job.datePosted)}
          </time>
        </Fact>
      </dl>

      {labels.length > 0 && (
        <ul aria-label="Labels" className="flex flex-wrap gap-1.5">
          {labels.map((label) => (
            <li key={label.id} className="flex">
              <LabelChip label={label} />
            </li>
          ))}
        </ul>
      )}
    </header>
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
