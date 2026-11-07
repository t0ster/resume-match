import { useEffect, useLayoutEffect, useRef } from "react"
import type { RefObject } from "react"
import { useQuery } from "@tanstack/react-query"
import { LoaderCircle, X } from "lucide-react"
import { cn } from "cn"
import { Button } from "#components/ui/button"
import { MarkdownContent } from "#components/ui/markdown-content"
import { resumeVersionQueryOptions } from "#pages/app/api/app.queries.ts"

/** A cited line to scroll to and highlight, with its criterion's other cited lines. */
export interface ResumeCitation {
  line: string
  cited: ReadonlySet<string>
}

/**
 * The selected resume version's numbered lines, as criteria cite them. Docked beside the job
 * pane's content when it has room, else overlaying its right side, making `covered` inert. Takes
 * focus on open; the opener restores it on close.
 */
export function ResumePanel({
  resumeVersionId,
  title,
  citation,
  onClose,
  covered,
}: {
  resumeVersionId: string
  title: string
  /** Undefined when opened without a citation. */
  citation: ResumeCitation | undefined
  onClose: () => void
  /** The job content the overlay covers; inert while covered. */
  covered: RefObject<HTMLElement | null>
}) {
  const version = useQuery(resumeVersionQueryOptions(resumeVersionId))
  const panel = useRef<HTMLElement>(null)
  const heading = useRef<HTMLParagraphElement>(null)
  const scroller = useRef<HTMLDivElement>(null)
  const lines =
    version.data?.status === "ready" ? version.data.structured.lines : undefined

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !event.defaultPrevented) onClose()
    }
    document.addEventListener("keydown", onKeyDown)
    return () => document.removeEventListener("keydown", onKeyDown)
  }, [onClose])

  // A citation focuses its line once loaded; otherwise the heading takes focus on open.
  useEffect(() => heading.current?.focus(), [])

  // Another version starts at the top, never at the previous version's offset.
  useLayoutEffect(() => {
    if (scroller.current) scroller.current.scrollTop = 0
  }, [resumeVersionId])

  // The overlay (absolute below the docked width) covers the content: keep focus out of it.
  useEffect(() => {
    const aside = panel.current
    const content = covered.current
    if (!aside?.parentElement || !content) return
    const sync = () => {
      content.inert = getComputedStyle(aside).position === "absolute"
    }
    const observer = new ResizeObserver(sync)
    observer.observe(aside.parentElement)
    return () => {
      observer.disconnect()
      content.inert = false
    }
  }, [covered])

  // Each citation is a new object, so citing the same line again scrolls back to it.
  useEffect(() => {
    const box = scroller.current
    if (!box || !citation || !lines) return
    const row = box.querySelector<HTMLElement>(
      `[data-line="${CSS.escape(citation.line)}"]`
    )
    if (!row) return
    box.scrollTop = row.offsetTop - box.clientHeight / 3
    row.focus({ preventScroll: true })
  }, [citation, lines])

  return (
    <aside
      ref={panel}
      aria-label="Resume preview"
      className="absolute inset-y-0 right-0 z-10 flex w-[min(28rem,92%)] flex-col border-l bg-background shadow-xl @2xl:static @2xl:w-[45%] @2xl:max-w-md @2xl:shrink-0 @2xl:shadow-none"
    >
      <div className="flex min-h-12 shrink-0 items-center justify-between gap-2 border-b px-4">
        <p
          ref={heading}
          tabIndex={-1}
          className="truncate text-sm font-semibold outline-none"
        >
          {title}
        </p>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Close resume"
          onClick={onClose}
        >
          <X />
        </Button>
      </div>
      <div
        ref={scroller}
        className="relative min-h-0 flex-1 overflow-y-auto overscroll-contain py-3"
      >
        {lines ? (
          <ol aria-label="Resume lines" className="text-xs leading-5">
            {lines.map((line) => (
              <li
                key={line.id}
                data-line={line.id}
                tabIndex={line.id === citation?.line ? -1 : undefined}
                aria-current={line.id === citation?.line || undefined}
                className={cn(
                  "flex gap-3 px-4 py-0.5 outline-none",
                  line.id === citation?.line
                    ? "bg-amber-200 dark:bg-amber-800"
                    : citation?.cited.has(line.id) &&
                        "bg-amber-50 dark:bg-amber-950"
                )}
              >
                <span className="w-8 shrink-0 text-right font-mono text-muted-foreground/70 select-none">
                  {line.id}
                </span>
                {/* Lines keep inline Markdown; render each like criterion evidence does. */}
                <div className="markdown-compact min-w-0 flex-1 break-words">
                  <MarkdownContent markdown={line.text} />
                </div>
              </li>
            ))}
          </ol>
        ) : (
          <p
            role={version.isError ? "alert" : "status"}
            className="flex items-center gap-2 px-4 text-sm text-muted-foreground"
          >
            {version.isPending ? (
              <>
                <LoaderCircle
                  aria-hidden="true"
                  className="size-4 animate-spin"
                />
                Loading resume…
              </>
            ) : version.isError ? (
              `The resume could not be loaded. ${version.error.message}`
            ) : version.data === null ? (
              "This resume version is no longer available."
            ) : version.data.status === "processing" ? (
              "This version is still processing; its text appears once ready."
            ) : (
              "This version failed to process; it has no text."
            )}
          </p>
        )}
      </div>
    </aside>
  )
}
