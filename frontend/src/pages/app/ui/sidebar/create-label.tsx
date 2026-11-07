import { useContext, useRef, useState } from "react"
import { useMutation, useQueryClient } from "@tanstack/react-query"
import { labelColorSchema } from "@repo/backend/job-list/schema"
import { Plus } from "lucide-react"
import { cn } from "cn"
import { Button } from "#components/ui/button"
import { FieldLegend, FieldSet } from "#components/ui/field"
import { Input } from "#components/ui/input"
import { RadioGroup, RadioGroupItem } from "#components/ui/radio-group"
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
  // One ID per entered label, so a retry after a lost response replays the same creation.
  const labelId = useRef<SavedLabel["id"] | undefined>(undefined)
  const client = useQueryClient()
  const setLabels = (update: (labels: SavedLabel[]) => SavedLabel[]) =>
    client.setQueryData(labelsQueryOptions.queryKey, (current) =>
      current ? update([...current]) : undefined
    )
  const mutation = useMutation({
    mutationFn: (label: SavedLabel) => createLabel({ data: label }),
    onMutate: async (label) => {
      // Cancel an older catalog read so it cannot overwrite the optimistic label.
      await client.cancelQueries(labelsQueryOptions)
      setLabels((labels) => [
        ...labels.filter((entry) => entry.id !== label.id),
        label,
      ])
    },
    onError: (_error, label) =>
      setLabels((labels) => labels.filter((entry) => entry.id !== label.id)),
    onSuccess: (label) => {
      setLabels((labels) =>
        labels.map((entry) => (entry.id === label.id ? label : entry))
      )
      labelId.current = undefined
      setOpen(false)
      setName("")
    },
    onSettled: () => client.invalidateQueries(labelsQueryOptions),
  })

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        if (mutation.isPending) return
        setOpen(next)
        if (!next) {
          setName("")
          labelId.current = undefined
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
            labelId.current ??= crypto.randomUUID() as SavedLabel["id"]
            mutation.mutate({ id: labelId.current, name: name.trim(), color })
          }}
        >
          <Input
            autoFocus
            aria-label="Label name"
            placeholder="e.g. Follow up"
            value={name}
            maxLength={40}
            disabled={mutation.isPending}
            onChange={(event) => {
              labelId.current = undefined
              setName(event.target.value)
            }}
          />
          <FieldSet disabled={mutation.isPending}>
            <FieldLegend className="mb-2 font-normal text-muted-foreground normal-case">
              Color
            </FieldLegend>
            <RadioGroup
              aria-label="Color"
              name="label-color"
              value={color}
              onValueChange={(next) => {
                labelId.current = undefined
                setColor(next)
              }}
              disabled={mutation.isPending}
              className="flex gap-2"
            >
              {labelColorSchema.literals.map((option) => (
                <RadioGroupItem
                  key={option}
                  value={option}
                  aria-label={option}
                  className={cn(
                    "size-5 cursor-pointer rounded-none border-0 ring-offset-2 ring-offset-popover after:inset-0 data-checked:ring-2 data-checked:ring-foreground [&_[data-slot=radio-group-indicator]]:hidden",
                    labelColorClasses[option].dot,
                    labelColorClasses[option].swatch
                  )}
                />
              ))}
            </RadioGroup>
          </FieldSet>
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
