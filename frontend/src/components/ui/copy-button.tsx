import { useEffect, useState } from "react"
import { Check, Copy, type LucideIcon, X } from "lucide-react"
import { Button } from "#components/ui/button"

/**
 * Icon button that copies `value` (or what it resolves to) to the clipboard; shows "Copied" or "Copy failed" for 1.5 s,
 * announced through its label and a live region. Clicks do not reach ancestors.
 */
export function CopyButton({
  value,
  label,
  icon = Copy,
  disabled,
}: {
  value: string | (() => Promise<string>)
  label: string
  icon?: LucideIcon
  disabled?: boolean
}) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle")
  useEffect(() => {
    if (state === "idle") return
    const timer = setTimeout(() => setState("idle"), 1_500)
    return () => clearTimeout(timer)
  }, [state])
  const message = { idle: "", copied: "Copied", failed: "Copy failed" }[state]
  const Icon = { idle: icon, copied: Check, failed: X }[state]

  return (
    <span className="inline-flex items-center gap-1">
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        aria-label={message ? `${label}: ${message}` : label}
        disabled={disabled}
        onClick={(event) => {
          event.stopPropagation()
          // A promised value goes through ClipboardItem, called synchronously: Safari rejects
          // clipboard writes made after an await, once the click's user activation is gone.
          const written =
            typeof value === "string"
              ? navigator.clipboard.writeText(value)
              : navigator.clipboard.write([
                  new ClipboardItem({
                    "text/plain": value().then(
                      (text) => new Blob([text], { type: "text/plain" })
                    ),
                  }),
                ])
          written.then(
            () => setState("copied"),
            () => setState("failed")
          )
        }}
      >
        <Icon aria-hidden="true" />
      </Button>
      <span
        aria-live="polite"
        className={
          state === "failed"
            ? "text-xs text-red-700 dark:text-red-300"
            : "text-xs text-muted-foreground"
        }
      >
        {message}
      </span>
    </span>
  )
}
