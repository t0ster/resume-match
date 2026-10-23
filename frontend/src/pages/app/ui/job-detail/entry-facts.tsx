import type { JobListEntry } from "@repo/backend/api/client"
import {
  percentLabel,
  presentRowClassifiers,
  professionalismAspectLabels,
  professionalismAspects,
  stageLabels,
} from "../../model/display"
import { longDate, monthLabel } from "../../model/format"
import { matchView } from "../../model/match-summary"
import type { MatchSummary } from "../../model/types"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "#components/ui/table"
import { MatchMeter } from "../shared/match-meter"

const assessmentColumns = [
  { key: "met", label: "Met" },
  { key: "unknown", label: "Unknown" },
  { key: "not_met", label: "Not met" },
] as const satisfies ReadonlyArray<{
  key: keyof MatchSummary["required"]
  label: string
}>

const importanceRows = [
  { key: "required", label: "Required" },
  { key: "preferred", label: "Preferred" },
] as const satisfies ReadonlyArray<{ key: keyof MatchSummary; label: string }>

/** Match counts by importance, as of the match's month. */
export function MatchFacts({ entry }: { entry: JobListEntry }) {
  const { summary, asOf } = entry.match
  return (
    <section aria-labelledby="match-heading" className="space-y-3">
      <h3 id="match-heading" className="text-sm font-semibold">
        Match
      </h3>
      <MatchMeter view={matchView(entry)} />
      {summary && (
        <Table className="max-w-md tabular-nums">
          <TableHeader>
            <TableRow>
              <TableHead>
                <span className="sr-only">Importance</span>
              </TableHead>
              {assessmentColumns.map((column) => (
                <TableHead key={column.key}>{column.label}</TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {importanceRows.map((row) => (
              <TableRow key={row.key}>
                <TableHead scope="row" className="text-foreground">
                  {row.label}
                </TableHead>
                {assessmentColumns.map((column) => (
                  <TableCell key={column.key}>
                    {summary[row.key][column.key]}
                  </TableCell>
                ))}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      {asOf && (
        <p className="text-xs text-muted-foreground">
          Assessed as of {monthLabel(asOf)}
        </p>
      )}
    </section>
  )
}

/** Stored classifier scores, with professionalism aspects; absent results are left out. */
export function ClassifierFacts({ entry }: { entry: JobListEntry }) {
  const { classifiers } = entry
  const scores = presentRowClassifiers(classifiers)
  const extended = classifiers["job-professionalism-extended"]

  return (
    <section aria-labelledby="classifiers-heading" className="space-y-3">
      <h3 id="classifiers-heading" className="text-sm font-semibold">
        Classifiers
      </h3>
      {scores.length === 0 && !extended ? (
        <p className="text-sm text-muted-foreground">No results yet.</p>
      ) : (
        <dl className="grid max-w-md grid-cols-[1fr_auto] gap-x-6 gap-y-1.5 text-sm">
          {scores.map((item) => (
            <ClassifierScoreRow
              key={item.id}
              term={item.name}
              score={item.score}
            />
          ))}
          {extended && (
            <>
              <ClassifierScoreRow
                term="Job professionalism (aspects)"
                score={extended.score}
              />
              {professionalismAspects.map((aspect) => (
                <ClassifierScoreRow
                  key={aspect}
                  term={professionalismAspectLabels[aspect]}
                  score={extended.aspects[aspect].score}
                  nested
                />
              ))}
            </>
          )}
        </dl>
      )}
    </section>
  )
}

/** One classifier score as a term and percentage. */
function ClassifierScoreRow({
  term,
  score,
  nested = false,
}: {
  term: string
  score: number
  nested?: boolean
}) {
  return (
    <>
      <dt className={nested ? "pl-4 text-muted-foreground" : undefined}>
        {term}
      </dt>
      <dd className="text-right tabular-nums">{percentLabel(score)}</dd>
    </>
  )
}

/** The stored triage state, read-only. */
export function TriageFacts({ entry }: { entry: JobListEntry }) {
  const facts: Array<{ term: string; value: string }> = [
    { term: "Stage", value: entry.stage ? stageLabels[entry.stage] : "Inbox" },
    {
      term: "Seen",
      value: entry.seenAt ? longDate(entry.seenAt) : "Not yet",
    },
    ...(entry.appliedAt
      ? [{ term: "Applied", value: longDate(entry.appliedAt) }]
      : []),
    ...(entry.starredAt
      ? [{ term: "Starred", value: longDate(entry.starredAt) }]
      : []),
    ...(entry.hiddenAt
      ? [{ term: "Hidden", value: longDate(entry.hiddenAt) }]
      : []),
    { term: "Note", value: entry.note ? "Has a note" : "None" },
  ]
  return (
    <section aria-labelledby="triage-heading" className="space-y-3">
      <h3 id="triage-heading" className="text-sm font-semibold">
        Triage
      </h3>
      <dl className="grid max-w-md grid-cols-[auto_1fr] gap-x-6 gap-y-1.5 text-sm">
        {facts.map((fact) => (
          <div key={fact.term} className="contents">
            <dt className="text-muted-foreground">{fact.term}</dt>
            <dd>{fact.value}</dd>
          </div>
        ))}
      </dl>
    </section>
  )
}
