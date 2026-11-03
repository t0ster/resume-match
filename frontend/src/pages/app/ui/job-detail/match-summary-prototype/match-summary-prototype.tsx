// PROTOTYPE: throwaway, see branch prototype/match-summary.
// Four match summary layouts on the live reading pane, switched by ?matchView=A|B|C|D;
// no param renders the current UI. Only ready matches use a prototype; other states keep the
// current Match facts and criteria fallbacks.
import type { ReactNode } from "react"
import { Separator } from "#components/ui/separator"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "#components/ui/table"
import { percentLabel } from "../../../model/display"
import type {
  JobDetail,
  MatchCounts,
  ResumeMatchItem,
} from "../../../model/types"
import { CriteriaSection } from "../criteria-section"

export const matchViews = ["current", "A", "B", "C", "D"] as const
export type MatchView = (typeof matchViews)[number]
export const matchViewLabels: Record<MatchView, string> = {
  current: "Current strip",
  A: "Criteria first",
  B: "Compact brief",
  C: "Split pane",
  D: "Compact table",
}

type ReadyDetail = Extract<JobDetail, { matchStatus: "ready" }>
type Props = {
  detail: ReadyDetail
  scores: ResumeMatchItem["scores"]
  /** Match heading, as-of month and resume picker, kept together with the summary. */
  heading: ReactNode
  /** Display title of the inspected resume. */
  resumeTitle: string
}

const importances = ["required", "preferred"] as const
const importanceName = { required: "Required", preferred: "Preferred" }
const scoreText = (score: number | undefined) =>
  score === undefined ? "–" : percentLabel(score)

/** Renders the chosen layout; it owns the Match section and the criteria table. */
export function MatchSummaryPrototype({
  view,
  ...props
}: Props & { view: Exclude<MatchView, "current"> }) {
  return view === "A" ? (
    <CriteriaFirst {...props} />
  ) : view === "B" ? (
    <CompactBrief {...props} />
  ) : view === "C" ? (
    <SplitPane {...props} />
  ) : (
    <CompactTable {...props} />
  )
}

/** A: each importance gets a wide labelled bar with all three counts; scores are a footnote row. */
function CriteriaFirst({ detail, scores, heading }: Props) {
  return (
    <>
      <section aria-labelledby="match-heading" className="space-y-4">
        {heading}
        <div className="space-y-4">
          {importances.map((importance) => (
            <ImportanceBreakdown
              key={importance}
              name={importanceName[importance]}
              counts={detail.counts[importance]}
            />
          ))}
        </div>
        <dl className="flex flex-wrap gap-x-6 gap-y-1 border-t pt-3 text-xs text-muted-foreground">
          <ScoreFact name="CV relevance" score={scores.cvRelevance} />
          <ScoreFact name="Seniority fit" score={scores.seniorityFit} />
          <ScoreFact
            name="Job professionalism"
            score={detail.scores.jobProfessionalism}
          />
        </dl>
      </section>
      <CriteriaSection detail={detail} />
    </>
  )
}

function ImportanceBreakdown({
  name,
  counts,
}: {
  name: string
  counts: MatchCounts
}) {
  const segment = (count: number) => `${(count / counts.total) * 100}%`
  return (
    <div className="space-y-1.5">
      <div className="flex items-baseline justify-between gap-3 text-sm">
        <span className="font-medium">{name}</span>
        <span className="tabular-nums">
          {counts.total === 0
            ? "No criteria"
            : `${counts.met} of ${counts.total} met`}
        </span>
      </div>
      {counts.total > 0 && (
        <>
          <div aria-hidden="true" className="flex h-2 overflow-hidden bg-muted">
            <span
              className="bg-emerald-500"
              style={{ width: segment(counts.met) }}
            />
            <span
              className="bg-amber-400"
              style={{ width: segment(counts.unknown) }}
            />
            <span
              className="bg-red-400"
              style={{ width: segment(counts.notMet) }}
            />
          </div>
          <p className="flex gap-4 text-xs text-muted-foreground tabular-nums">
            <span className="text-emerald-700">{counts.met} met</span>
            <span className="text-amber-700">{counts.unknown} unknown</span>
            <span className="text-red-700">{counts.notMet} not met</span>
          </p>
        </>
      )}
    </div>
  )
}

function ScoreFact({
  name,
  score,
}: {
  name: string
  score: number | undefined
}) {
  return (
    <div className="flex gap-1.5">
      <dt>{name}</dt>
      <dd className="font-medium text-foreground tabular-nums">
        {scoreText(score)}
      </dd>
    </div>
  )
}

/** B: one sentence per importance from the counts, then inline facts; no cards or bars. */
function CompactBrief({ detail, scores, heading }: Props) {
  return (
    <>
      <section aria-labelledby="match-heading" className="space-y-3">
        {heading}
        <ul className="space-y-1 text-sm">
          {importances.map((importance) => (
            <li key={importance}>
              <span className="font-medium">{importanceName[importance]}:</span>{" "}
              {countSentence(detail.counts[importance])}
            </li>
          ))}
        </ul>
        <p className="text-xs text-muted-foreground">
          This resume: CV relevance{" "}
          <span className="text-foreground tabular-nums">
            {scoreText(scores.cvRelevance)}
          </span>
          , seniority fit{" "}
          <span className="text-foreground tabular-nums">
            {scoreText(scores.seniorityFit)}
          </span>
          . This job: professionalism{" "}
          <span className="text-foreground tabular-nums">
            {scoreText(detail.scores.jobProfessionalism)}
          </span>
          .
        </p>
      </section>
      <CriteriaSection detail={detail} />
    </>
  )
}

/** Plain counts only; Unknown is reported separately and never folded into "not met". */
function countSentence(counts: MatchCounts) {
  if (counts.total === 0) return "no criteria."
  const rest = [
    counts.unknown > 0 && `${counts.unknown} unknown`,
    counts.notMet > 0 && `${counts.notMet} not met`,
  ].filter(Boolean)
  return `${counts.met} of ${counts.total} met${rest.length ? `, ${rest.join(", ")}` : ""}.`
}

/** C: criteria are the main column; counts and scores sit in a narrow aside that stacks when narrow. */
function SplitPane({ detail, scores, heading }: Props) {
  return (
    <div className="@container">
      {/* Narrow: heading, scores, criteria. Wide: scores move to a right-hand column. */}
      <div className="grid gap-6 @2xl:grid-cols-[minmax(0,1fr)_11rem]">
        <section aria-labelledby="match-heading" className="@2xl:col-start-1">
          {heading}
        </section>
        <aside
          aria-label="Match scores"
          className="h-fit space-y-4 self-start border bg-muted/30 p-4 text-sm @2xl:sticky @2xl:top-0 @2xl:col-start-2 @2xl:row-span-2 @2xl:row-start-1"
        >
          <dl className="space-y-3">
            {importances.map((importance) => {
              const counts = detail.counts[importance]
              return (
                <div key={importance}>
                  <dt className="text-xs text-muted-foreground">
                    {importanceName[importance]} criteria
                  </dt>
                  <dd className="tabular-nums">
                    {counts.total === 0 ? (
                      "None"
                    ) : (
                      <>
                        <span className="text-base font-semibold">
                          {counts.met}
                        </span>
                        /{counts.total} met
                        <span className="block text-xs text-muted-foreground">
                          {counts.unknown} unknown · {counts.notMet} not met
                        </span>
                      </>
                    )}
                  </dd>
                </div>
              )
            })}
          </dl>
          <Separator />
          <div className="space-y-1.5">
            <p className="text-xs text-muted-foreground">This resume</p>
            <dl className="space-y-1.5">
              <AsideScore name="CV relevance" score={scores.cvRelevance} />
              <AsideScore name="Seniority fit" score={scores.seniorityFit} />
            </dl>
            <p className="pt-2 text-xs text-muted-foreground">This job</p>
            <dl>
              <AsideScore
                name="Professionalism"
                score={detail.scores.jobProfessionalism}
              />
            </dl>
          </div>
        </aside>
        <div className="min-w-0 @2xl:col-start-1">
          <CriteriaSection detail={detail} />
        </div>
      </div>
    </div>
  )
}

function AsideScore({
  name,
  score,
}: {
  name: string
  score: number | undefined
}) {
  return (
    <div className="flex justify-between gap-3">
      <dt>{name}</dt>
      <dd className="tabular-nums">{scoreText(score)}</dd>
    </div>
  )
}

/**
 * D: one table row per resume (today only the inspected one), shaped so more rows could be added;
 * job professionalism is a job-level fact beside the table, not a column.
 */
function CompactTable({ detail, scores, heading, resumeTitle }: Props) {
  const met = (counts: MatchCounts) =>
    counts.total === 0 ? "–" : `${counts.met}/${counts.total}`
  return (
    <>
      <section aria-labelledby="match-heading" className="space-y-3">
        {heading}
        <Table className="border text-sm">
          <TableHeader className="bg-muted/40 text-xs [&_th]:whitespace-normal">
            <TableRow>
              <TableHead>Resume</TableHead>
              <TableHead className="text-right">Required met</TableHead>
              <TableHead className="text-right">Preferred met</TableHead>
              <TableHead className="text-right">CV relevance</TableHead>
              <TableHead className="text-right">Seniority fit</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            <TableRow>
              <TableCell className="font-medium">{resumeTitle}</TableCell>
              <TableCell className="text-right tabular-nums">
                {met(detail.counts.required)}
              </TableCell>
              <TableCell className="text-right tabular-nums">
                {met(detail.counts.preferred)}
              </TableCell>
              <TableCell className="text-right tabular-nums">
                {scoreText(scores.cvRelevance)}
              </TableCell>
              <TableCell className="text-right tabular-nums">
                {scoreText(scores.seniorityFit)}
              </TableCell>
            </TableRow>
          </TableBody>
        </Table>
        <p className="text-xs text-muted-foreground">
          Job professionalism (this job):{" "}
          <span className="text-foreground tabular-nums">
            {scoreText(detail.scores.jobProfessionalism)}
          </span>
        </p>
      </section>
      <CriteriaSection detail={detail} />
    </>
  )
}
