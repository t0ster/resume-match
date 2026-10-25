import { useContext, useState } from "react"
import { useMutation, useQueryClient } from "@tanstack/react-query"
import { labelColorSchema } from "@repo/backend/api/client"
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
import { labelColorClasses } from "../../model/labels"
import type { SavedLabel } from "../../model/types"
import { createLabel } from "../../api/app.functions"
import { labelsQueryOptions } from "../../api/app.queries"
import { LabelCatalog } from "../../state/label-catalog"

/** Saves before closing; failures preserve the entered name and color for retry. */
export function CreateLabel() {
  const catalog = useContext(LabelCatalog)
  const [open, setOpen] = useState(false)
  const [name, setName] = useState("")
  const [color, setColor] = useState<SavedLabel["color"]>("sky")
  const client = useQueryClient()
  const mutation = useMutation({
    mutationFn: () => createLabel({ data: { name, color } }),
    onSuccess: async (label) => {
      // Cancel an older catalog read before inserting the confirmed saved label.
      await client.cancelQueries(labelsQueryOptions)
      client.setQueryData(labelsQueryOptions.queryKey, (current) =>
        current
          ? [...current.filter((entry) => entry.id !== label.id), label]
          : undefined
      )
      void client.invalidateQueries(labelsQueryOptions)
      setOpen(false)
      setName("")
    },
  })

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        if (mutation.isPending) return
        setOpen(next)
        if (!next) {
          setName("")
          mutation.reset()
        }
      }}
    >
      <PopoverTrigger
        render={
          <Button
            variant="ghost"
            size="icon-xs"
            aria-label="Create label"
            disabled={catalog === undefined}
          >
            <Plus aria-hidden="true" />
          </Button>
        }
      />
      <PopoverContent align="start" className="w-64">
        <PopoverTitle className="text-sm font-semibold">New label</PopoverTitle>
        <form
          className="space-y-4"
          onSubmit={(event) => {
            event.preventDefault()
            if (!name.trim() || mutation.isPending) return
            mutation.mutate()
          }}
        >
          <Input
            autoFocus
            aria-label="Label name"
            placeholder="e.g. Follow up"
            value={name}
            maxLength={40}
            disabled={mutation.isPending}
            onChange={(event) => setName(event.target.value)}
          />
          <fieldset disabled={mutation.isPending}>
            <legend className="mb-2 text-xs text-muted-foreground">
              Color
            </legend>
            <div className="flex gap-2">
              {labelColorSchema.options.map((option) => (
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
          {mutation.isError && (
            <p role="alert" className="text-sm text-destructive">
              {mutation.error.message}
            </p>
          )}
          <Button
            type="submit"
            size="sm"
            className="w-full"
            disabled={!name.trim() || mutation.isPending}
          >
            {mutation.isPending ? "Saving…" : "Create"}
          </Button>
        </form>
      </PopoverContent>
    </Popover>
  )
}
