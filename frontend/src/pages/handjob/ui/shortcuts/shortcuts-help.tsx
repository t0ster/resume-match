import { Keyboard } from "lucide-react"
import { Button } from "#components/ui/button"
import { Kbd } from "#components/ui/kbd"
import {
  Popover,
  PopoverContent,
  PopoverTitle,
  PopoverTrigger,
} from "#components/ui/popover"
import { shortcutList } from "./use-shortcuts"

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
