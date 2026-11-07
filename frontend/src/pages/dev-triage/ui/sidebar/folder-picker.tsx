import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from "#components/ui/select"
import { stageLabels } from "../../model/display"
import { decodeFolder, encodeFolder } from "../../model/folders"
import type { Folder } from "../../model/folders"
import { stages } from "../../model/types"
import type { Label } from "../../model/types"

/** Folder choice on screens without the sidebar. */
export function FolderPicker({
  folder,
  labels,
  onChange,
}: {
  folder: Folder
  labels: Array<Label>
  onChange: (folder: Folder) => void
}) {
  const base: Array<{ value: string; label: string }> = [
    { value: "inbox", label: "Inbox" },
    { value: "starred", label: "Starred" },
    { value: "all", label: "All jobs" },
    { value: "hidden", label: "Hidden" },
  ]
  const stageItems = stages.map((stage) => ({
    value: `stage:${stage}`,
    label: stageLabels[stage],
  }))
  const labelItems = labels.map((label) => ({
    value: `label:${label.id}`,
    label: label.name,
  }))
  return (
    <Select
      items={[...base, ...stageItems, ...labelItems]}
      value={encodeFolder(folder)}
      onValueChange={(value) => value && onChange(decodeFolder(value))}
    >
      <SelectTrigger aria-label="Folder" className="h-9 flex-1">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectGroup>
          {base.map((item) => (
            <SelectItem key={item.value} value={item.value}>
              {item.label}
            </SelectItem>
          ))}
        </SelectGroup>
        <SelectSeparator />
        <SelectGroup>
          <SelectLabel>Pipeline</SelectLabel>
          {stageItems.map((item) => (
            <SelectItem key={item.value} value={item.value}>
              {item.label}
            </SelectItem>
          ))}
        </SelectGroup>
        {labelItems.length > 0 && (
          <SelectGroup>
            <SelectLabel>Labels</SelectLabel>
            {labelItems.map((item) => (
              <SelectItem key={item.value} value={item.value}>
                {item.label}
              </SelectItem>
            ))}
          </SelectGroup>
        )}
      </SelectContent>
    </Select>
  )
}
