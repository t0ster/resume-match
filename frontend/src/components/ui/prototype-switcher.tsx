import { useEffect } from "react"
import { ArrowLeft, ArrowRight } from "lucide-react"
import { Button } from "#components/ui/button"

/** Development-only proposal switcher; the host route keeps the selection in the URL. */
export function PrototypeSwitcher<TKey extends string>({
  variants,
  current,
  onChange,
}: {
  variants: ReadonlyArray<{ key: TKey; label: string }>
  current: TKey
  onChange: (key: TKey) => void
}) {
  const index = variants.findIndex((variant) => variant.key === current)
  function cycle(direction: number) {
    const next = variants.at(
      (index + direction + variants.length) % variants.length
    )
    if (next) onChange(next.key)
  }
  useEffect(() => {
    if (!import.meta.env.DEV) return
    function onKeyDown(event: KeyboardEvent) {
      if (
        event.defaultPrevented ||
        event.altKey ||
        event.ctrlKey ||
        event.metaKey ||
        (event.target instanceof HTMLElement &&
          event.target.closest(
            "input, textarea, select, button, a, [contenteditable], [role=tab]"
          ))
      )
        return
      if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
        event.preventDefault()
        cycle(event.key === "ArrowLeft" ? -1 : 1)
      }
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  })
  if (!import.meta.env.DEV) return null
  return (
    <nav
      aria-label="Prototype options"
      className="fixed bottom-4 left-1/2 z-50 flex -translate-x-1/2 items-center gap-2 rounded-full border bg-foreground px-2 py-2 text-background shadow-xl"
    >
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label="Previous option"
        onClick={() => cycle(-1)}
        className="rounded-full hover:bg-background/20 hover:text-background"
      >
        <ArrowLeft />
      </Button>
      <div className="min-w-52 text-center text-xs">
        <p className="text-background/70">
          List ownership · {index + 1}/{variants.length}
        </p>
        <p>{variants.at(index)?.label}</p>
      </div>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label="Next option"
        onClick={() => cycle(1)}
        className="rounded-full hover:bg-background/20 hover:text-background"
      >
        <ArrowRight />
      </Button>
    </nav>
  )
}
