import { useState } from "react"
import { Plus } from "lucide-react"
import { cn } from "cn"
import { Button } from "#components/ui/button"
import { Input } from "#components/ui/input"
import {
  Popover,
  PopoverContent,
  PopoverTitle,
  PopoverTrigger,
} from "#components/ui/popover"
import { labelColorClasses } from "../../model/display"
import { labelColors } from "../../model/types"
import type { LabelColor } from "../../model/types"

export function CreateLabel({
  onCreate,
}: {
  onCreate?: (name: string, color: LabelColor) => void
}) {
  const [open, setOpen] = useState(false)
  const [name, setName] = useState("")
  const [color, setColor] = useState<LabelColor>("sky")

  if (!onCreate)
    return (
      <Button variant="ghost" size="icon-xs" aria-label="Create label" disabled>
        <Plus aria-hidden="true" />
      </Button>
    )

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next)
        if (!next) setName("")
      }}
    >
      <PopoverTrigger
        render={
          <Button variant="ghost" size="icon-xs" aria-label="Create label">
            <Plus aria-hidden="true" />
          </Button>
        }
      />
      <PopoverContent align="start" side="right" className="w-64">
        <PopoverTitle className="text-sm font-semibold">New label</PopoverTitle>
        <form
          className="space-y-4"
          onSubmit={(event) => {
            event.preventDefault()
            if (!name.trim()) return
            onCreate(name, color)
            setOpen(false)
            setName("")
          }}
        >
          <Input
            autoFocus
            aria-label="Label name"
            placeholder="e.g. Follow up"
            value={name}
            maxLength={40}
            onChange={(event) => setName(event.target.value)}
          />
          <fieldset>
            <legend className="mb-2 text-xs text-muted-foreground">
              Color
            </legend>
            <div className="flex gap-2">
              {labelColors.map((option) => (
                <label key={option} className="cursor-pointer">
                  <input
                    type="radio"
                    name="label-color"
                    value={option}
                    checked={color === option}
                    onChange={() => setColor(option)}
                    className="peer sr-only"
                  />
                  <span className="sr-only">{option}</span>
                  <span
                    aria-hidden="true"
                    className={cn(
                      "block size-5 ring-offset-2 ring-offset-popover peer-checked:ring-2 peer-checked:ring-foreground peer-focus-visible:ring-2 peer-focus-visible:ring-ring",
                      labelColorClasses[option].dot
                    )}
                  />
                </label>
              ))}
            </div>
          </fieldset>
          <Button
            type="submit"
            size="sm"
            className="w-full"
            disabled={!name.trim()}
          >
            Create
          </Button>
        </form>
      </PopoverContent>
    </Popover>
  )
}
