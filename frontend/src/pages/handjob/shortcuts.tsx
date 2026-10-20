import { useEffect, useRef } from "react"
import { Keyboard } from "lucide-react"
import { Button } from "#components/ui/button"
import { Kbd } from "#components/ui/kbd"
import {
  Popover,
  PopoverContent,
  PopoverTitle,
  PopoverTrigger,
} from "#components/ui/popover"

export type ShortcutHandlers = Partial<Record<ShortcutKey, () => void>>

const shortcutList = [
  { key: "j", label: "Older job" },
  { key: "k", label: "Newer job" },
  { key: "x", label: "Check job" },
  { key: "s", label: "Star" },
  { key: "h", label: "Hide / unhide" },
  { key: "u", label: "Mark as unread" },
  { key: "i", label: "Move to Interested" },
  { key: "a", label: "Move to Applied" },
  { key: "/", label: "Search" },
  { key: "Escape", label: "Close job / uncheck all" },
  { key: "?", label: "Show shortcuts" },
] as const

type ShortcutKey = (typeof shortcutList)[number]["key"]

const shortcutKeys = new Set<string>(shortcutList.map((item) => item.key))

function isTyping(target: EventTarget | null) {
  if (!(target instanceof HTMLElement)) return false
  return (
    target.isContentEditable ||
    ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName) ||
    target.closest("[role=menu],[role=listbox],[role=dialog]") !== null
  )
}

/** Gmail-style single-key shortcuts; inactive while typing or inside menus. */
export function useShortcuts(handlers: ShortcutHandlers) {
  const latest = useRef(handlers)
  latest.current = handlers

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return
      if (event.key !== "Escape" && isTyping(event.target)) return
      if (!shortcutKeys.has(event.key)) return
      const handler = latest.current[event.key as ShortcutKey]
      if (!handler) return
      event.preventDefault()
      handler()
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [])
}

export function ShortcutsHelp({
  open,
  onOpenChange,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverTrigger
        render={
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Keyboard shortcuts"
          >
            <Keyboard aria-hidden="true" />
          </Button>
        }
      />
      <PopoverContent align="end" className="w-72">
        <PopoverTitle className="text-sm font-semibold">
          Keyboard shortcuts
        </PopoverTitle>
        <dl className="space-y-1.5 text-sm">
          {shortcutList.map((item) => (
            <div
              key={item.key}
              className="flex items-center justify-between gap-4"
            >
              <dt className="text-muted-foreground">{item.label}</dt>
              <dd>
                <Kbd>{item.key === "Escape" ? "Esc" : item.key}</Kbd>
              </dd>
            </div>
          ))}
        </dl>
      </PopoverContent>
    </Popover>
  )
}
