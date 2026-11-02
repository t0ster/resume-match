// PROTOTYPE: development-only comparison controls on feat/criteria-ui.
import { useNavigate, useRouter } from "@tanstack/react-router"
import { Button } from "#components/ui/button"

const variants = ["B", "C", "D", "E"] as const
const labels = {
  B: "Baseline",
  C: "Unified toolbar",
  D: "Quiet toolbar",
  E: "Status sections",
}

/** Focus-scoped arrows avoid intercepting app navigation, editors and modal keys. */
export function CriteriaPrototypeSwitcher({
  current,
}: {
  current: (typeof variants)[number]
}) {
  const navigate = useNavigate({ from: "/" })
  const router = useRouter()
  const cycle = (direction: number) => {
    const criteria =
      variants[
        (variants.indexOf(current) + direction + variants.length) %
          variants.length
      ]
    void navigate({
      search: (previous) => ({
        ...router.state.location.search,
        ...previous,
        criteria,
      }),
      replace: true,
      resetScroll: false,
    })
  }
  return (
    <nav
      aria-label="Criteria prototypes"
      className="fixed bottom-4 left-1/2 z-40 flex max-w-[calc(100vw-2rem)] -translate-x-1/2 items-center gap-2 border bg-background px-2 py-1 shadow-lg"
      onKeyDown={(event) => {
        if (event.ctrlKey || event.altKey || event.metaKey || event.shiftKey)
          return
        const target = event.target
        if (
          !(target instanceof HTMLElement) ||
          target.isContentEditable ||
          target.closest(
            "input,textarea,select,[contenteditable],[role=menu],[role=listbox],[role=dialog],[role=alertdialog]"
          ) ||
          document.querySelector("[role=dialog],[role=alertdialog],[role=menu]")
        )
          return
        if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return
        event.preventDefault()
        event.stopPropagation()
        cycle(event.key === "ArrowLeft" ? -1 : 1)
      }}
    >
      <Button
        variant="ghost"
        size="xs"
        aria-label="Previous criteria prototype"
        onClick={() => cycle(-1)}
      >
        ←
      </Button>
      <span className="text-center text-xs" aria-live="polite">
        {current} · {labels[current]}
      </span>
      <Button
        variant="ghost"
        size="xs"
        aria-label="Next criteria prototype"
        onClick={() => cycle(1)}
      >
        →
      </Button>
    </nav>
  )
}
