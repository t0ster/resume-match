// PROTOTYPE: throwaway Match strip help affordances; not for landing.
// Match strip help affordances, switched by ?metricHelp=A|B|C on the real strip; absent keeps A.
import { Info } from "lucide-react"
import { useNavigate } from "@tanstack/react-router"
import { cn } from "cn"
import { Button } from "#components/ui/button"
import { Popover, PopoverContent, PopoverTrigger } from "#components/ui/popover"
import { MetricTerm, metricLabel } from "../entry-facts"

export const metricHelpViews = ["A", "B", "C"] as const
export type MetricHelpView = (typeof metricHelpViews)[number]
const metricHelpLabels: Record<MetricHelpView, string> = {
  A: "Icon",
  B: "Dashed label",
  C: "Label + info",
}

type TermProps = { label: string; help: string }

function HelpContent({ label, help }: TermProps) {
  return (
    <PopoverContent
      align="start"
      className="w-64 text-sm font-normal tracking-normal normal-case"
    >
      <p className="font-medium">{label}</p>
      <p className="-mt-2 text-muted-foreground">{help}</p>
    </PopoverContent>
  )
}

// The label is the trigger; -my-1 keeps the 24px hit area from growing the row.
const labelTrigger =
  "-my-1 inline-flex min-h-6 items-center gap-1 rounded-sm text-left uppercase outline-none focus-visible:ring-2 focus-visible:ring-ring/50"

/** B: dashed-underlined label with a help cursor; one Popover opens on hover and toggles on click, tap or Enter. */
function DashedTerm({ label, help }: TermProps) {
  return (
    <dt className={metricLabel}>
      <Popover>
        <PopoverTrigger
          openOnHover
          delay={200}
          className={cn(
            labelTrigger,
            "cursor-help underline decoration-muted-foreground/60 decoration-dashed underline-offset-4"
          )}
        >
          {label}
        </PopoverTrigger>
        <HelpContent label={label} help={help} />
      </Popover>
    </dt>
  )
}

/** C: the whole label with a small info icon is one click Popover trigger. */
function InfoTerm({ label, help }: TermProps) {
  return (
    <dt className={metricLabel}>
      <Popover>
        <PopoverTrigger
          className={cn(labelTrigger, "cursor-pointer hover:text-foreground")}
        >
          {label}
          <Info aria-hidden="true" className="size-3 shrink-0" />
        </PopoverTrigger>
        <HelpContent label={label} help={help} />
      </Popover>
    </dt>
  )
}

export const metricHelpTerms: Record<MetricHelpView, typeof MetricTerm> = {
  A: MetricTerm,
  B: DashedTerm,
  C: InfoTerm,
}

/** Dev-only bar cycling A/B/C; arrows act only while it has focus. */
export function MetricHelpSwitcher({ current }: { current: MetricHelpView }) {
  const navigate = useNavigate({ from: "/" })
  const cycle = (direction: number) => {
    const next =
      metricHelpViews[(metricHelpViews.indexOf(current) + direction + 3) % 3]
    void navigate({
      search: (previous) => ({ ...previous, metricHelp: next }),
      replace: true,
      resetScroll: false,
    })
  }
  return (
    <nav
      aria-label="Metric help prototypes"
      className="fixed bottom-4 left-1/2 z-40 flex -translate-x-1/2 items-center gap-2 border bg-background px-2 py-1 shadow-lg"
      onKeyDown={(event) => {
        if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey)
          return
        if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return
        event.preventDefault()
        cycle(event.key === "ArrowLeft" ? -1 : 1)
      }}
    >
      <Button
        variant="ghost"
        size="xs"
        aria-label="Previous metric help prototype"
        onClick={() => cycle(-1)}
      >
        ←
      </Button>
      <span className="text-xs" aria-live="polite">
        Help {current} · {metricHelpLabels[current]}
      </span>
      <Button
        variant="ghost"
        size="xs"
        aria-label="Next metric help prototype"
        onClick={() => cycle(1)}
      >
        →
      </Button>
    </nav>
  )
}
