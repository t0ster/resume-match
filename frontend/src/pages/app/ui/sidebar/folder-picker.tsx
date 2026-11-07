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
import {
  decodeFolder,
  encodeFolder,
  folderTitle,
  folders,
} from "../../model/folders"
import type { Folder } from "../../model/folders"
import { useLabelCatalog } from "../../state/label-catalog"

const items = folders.map((folder) => ({
  value: encodeFolder(folder),
  label: folderTitle(folder),
}))
const systemItems = items.filter(
  (item) => item.value !== "all" && !item.value.startsWith("stage:")
)
const pipelineItems = items.filter(
  (item) => item.value === "all" || item.value.startsWith("stage:")
)

/** Folder choice on screens without the sidebar. */
export function FolderPicker({
  folder,
  onChange,
}: {
  folder: Folder
  onChange: (folder: Folder) => void
}) {
  const labels = useLabelCatalog()
  const labelItems = labels.map((label) => ({
    value: `label:${label.id}`,
    label: label.name,
  }))
  return (
    <Select
      items={[...items, ...labelItems]}
      value={encodeFolder(folder)}
      onValueChange={(value) => {
        const next = value ? decodeFolder(value, labels) : undefined
        if (next) onChange(next)
      }}
    >
      <SelectTrigger aria-label="Folder" className="h-9 flex-1">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectGroup>
          {systemItems.map((item) => (
            <SelectItem key={item.value} value={item.value}>
              {item.label}
            </SelectItem>
          ))}
        </SelectGroup>
        <SelectSeparator />
        <SelectGroup>
          <SelectLabel>Pipeline</SelectLabel>
          {pipelineItems.map((item) => (
            <SelectItem key={item.value} value={item.value}>
              {item.label}
            </SelectItem>
          ))}
        </SelectGroup>
        <SelectSeparator />
        <SelectGroup>
          <SelectLabel>Labels</SelectLabel>
          {labelItems.map((item) => (
            <SelectItem key={item.value} value={item.value}>
              {item.label}
            </SelectItem>
          ))}
        </SelectGroup>
      </SelectContent>
    </Select>
  )
}
