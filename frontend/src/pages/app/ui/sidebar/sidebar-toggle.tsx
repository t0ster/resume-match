import { useEffect, useState } from "react"
import { PanelLeftClose, PanelLeftOpen } from "lucide-react"
import { Button } from "#components/ui/button"

const storageKey = "app.sidebarCollapsed"

/** Collapsed state persisted in localStorage; read after mount so SSR markup matches. */
export function useSidebarCollapsed() {
  const [collapsed, setCollapsed] = useState(false)
  useEffect(() => {
    try {
      setCollapsed(localStorage.getItem(storageKey) === "true")
    } catch {
      // Storage blocked: stay expanded.
    }
  }, [])
  const set = (next: boolean) => {
    setCollapsed(next)
    try {
      localStorage.setItem(storageKey, String(next))
    } catch {
      // Storage blocked: the choice lasts until reload.
    }
  }
  return [collapsed, set] as const
}

export function SidebarToggle({
  collapsed,
  onChange,
}: {
  collapsed: boolean
  onChange: (collapsed: boolean) => void
}) {
  const Icon = collapsed ? PanelLeftOpen : PanelLeftClose
  return (
    <Button
      variant="ghost"
      size="icon"
      // Ghost tints aria-expanded (menu triggers); this toggle stays clear until hover.
      className="shrink-0 aria-expanded:bg-transparent aria-expanded:hover:bg-muted"
      aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
      aria-expanded={!collapsed}
      onClick={() => onChange(!collapsed)}
    >
      <Icon aria-hidden="true" />
    </Button>
  )
}
