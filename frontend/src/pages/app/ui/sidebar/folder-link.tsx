import type { ReactNode } from "react"
import { cn } from "cn"
import { Tooltip, TooltipContent, TooltipTrigger } from "#components/ui/tooltip"
import type { FolderCount } from "../../model/folders"

/**
 * One sidebar folder; shows the unseen count (bold when nonzero) or the total, once known.
 * Collapsed, only the icon shows; name and count move to a tooltip.
 */
export function FolderLink({
  icon,
  name,
  count,
  active,
  countUnseen = false,
  onSelect,
  collapsed = false,
}: {
  icon: ReactNode
  name: string
  /** Undefined while no job list is shown. */
  count: FolderCount | undefined
  active: boolean
  countUnseen?: boolean
  onSelect: () => void
  collapsed?: boolean
}) {
  const shown = count && (countUnseen ? count.unseen : count.total)
  const selected =
    active &&
    "bg-sidebar-primary/10 font-semibold text-sidebar-foreground hover:bg-sidebar-primary/15"
  if (collapsed)
    return (
      <li>
        <Tooltip>
          <TooltipTrigger
            render={
              <button
                type="button"
                aria-label={name}
                aria-current={active ? "page" : undefined}
                onClick={onSelect}
                className={cn(
                  "flex h-8 w-full items-center justify-center text-sidebar-foreground/80 transition-colors outline-none hover:bg-sidebar-accent focus-visible:ring-2 focus-visible:ring-ring/40 [&_svg]:size-4",
                  selected
                )}
              >
                {icon}
              </button>
            }
          />
          <TooltipContent side="right">
            {shown !== undefined ? `${name} · ${shown}` : name}
          </TooltipContent>
        </Tooltip>
      </li>
    )
  return (
    <li>
      <button
        type="button"
        aria-current={active ? "page" : undefined}
        onClick={onSelect}
        className={cn(
          "flex h-8 w-full items-center gap-3 pr-3 pl-5 text-left text-sm text-sidebar-foreground/80 transition-colors outline-none hover:bg-sidebar-accent focus-visible:ring-2 focus-visible:ring-ring/40",
          selected,
          countUnseen && shown && "font-semibold text-sidebar-foreground"
        )}
      >
        <span className="flex size-4 shrink-0 items-center justify-center [&_svg]:size-4">
          {icon}
        </span>
        <span className="flex-1 truncate">{name}</span>
        {shown ? (
          <span className="text-xs text-muted-foreground tabular-nums">
            {shown}
          </span>
        ) : null}
      </button>
    </li>
  )
}
