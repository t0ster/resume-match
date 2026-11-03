import { useEffect, useRef } from "react"

/** Navigation and persisted job action shortcuts; disabled while typing or inside menus. */
export const shortcutList = [
  { key: "j", label: "Older job" },
  { key: "k", label: "Newer job" },
  { key: "x", label: "Check job" },
  { key: "s", label: "Star / unstar job" },
  { key: "e", label: "Archive / unarchive" },
  { key: "h", label: "Move to trash / restore job" },
  { key: "u", label: "Mark unread and close" },
  { key: "a", label: "Move to Applied" },
  { key: "/", label: "Search" },
  { key: "Escape", label: "Close job / uncheck all" },
  { key: "?", label: "Show shortcuts" },
] as const

type ShortcutKey = (typeof shortcutList)[number]["key"]

export type ShortcutHandlers = Partial<Record<ShortcutKey, () => void>>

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
      if (document.querySelector('[role="alertdialog"]')) return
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
