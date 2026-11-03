// PROTOTYPE: throwaway, see branch prototype/match-summary. Dev-only variant switcher.
import { useNavigate } from "@tanstack/react-router"
import { Button } from "#components/ui/button"
import {
  matchViewLabels,
  matchViews,
  type MatchView,
} from "./match-summary-prototype"

/** Arrow keys cycle only while the switcher has focus, so app J/K and inputs are untouched. */
export function MatchSummarySwitcher({ current }: { current: MatchView }) {
  const navigate = useNavigate({ from: "/" })
  const cycle = (direction: number) => {
    const next =
      matchViews[
        (matchViews.indexOf(current) + direction + matchViews.length) %
          matchViews.length
      ]
    void navigate({
      // "current" drops the key so the URL matches the real UI.
      search: (previous) => ({
        ...previous,
        matchView: next === "current" ? undefined : next,
      }),
      replace: true,
      resetScroll: false,
    })
  }
  return (
    <nav
      aria-label="Match summary prototypes"
      className="fixed bottom-4 left-1/2 z-40 flex max-w-[calc(100vw-2rem)] -translate-x-1/2 items-center gap-2 border bg-background px-2 py-1 shadow-lg"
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
        aria-label="Previous match summary prototype"
        onClick={() => cycle(-1)}
      >
        ←
      </Button>
      <span className="text-center text-xs" aria-live="polite">
        {current === "current" ? "Baseline" : current} ·{" "}
        {matchViewLabels[current]}
      </span>
      <Button
        variant="ghost"
        size="xs"
        aria-label="Next match summary prototype"
        onClick={() => cycle(1)}
      >
        →
      </Button>
    </nav>
  )
}
