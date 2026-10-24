import { Banknote, CalendarDays, MapPin, WifiOff } from "lucide-react"
import { locationTypeLabels } from "../../model/display"
import { longDate, salaryLabel } from "../../model/format"
import type { JobListItem } from "../../model/types"

/** Job title, company and the posting facts the job list item carries. */
export function JobHeader({
  item,
  titleId,
}: {
  item: JobListItem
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
      </div>

      {item.offline && (
        <p className="flex items-center gap-2 bg-red-500/10 px-3 py-2 text-sm text-red-700">
          <WifiOff aria-hidden="true" className="size-4" />
          This posting is no longer active.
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
            <span className="tabular-nums">{salaryLabel(item.salary)}</span>
          </Fact>
        )}
        <Fact icon={<CalendarDays />} term="Posted">
          <time dateTime={item.datePosted}>{longDate(item.datePosted)}</time>
        </Fact>
      </dl>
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
      className="flex size-11 shrink-0 items-center justify-center bg-foreground text-sm font-semibold text-background"
    >
      {initials}
    </span>
  )
}
