import { stageLabels } from "./display"
import type { Fit, Label, Stage } from "./types"

/** Sidebar destinations; every folder except "hidden" excludes hidden fits. */
export type Folder =
  | { kind: "inbox" }
  | { kind: "starred" }
  | { kind: "all" }
  | { kind: "hidden" }
  | { kind: "stage"; stage: Stage }
  | { kind: "label"; labelId: string }

export function sameFolder(a: Folder, b: Folder): boolean {
  if (a.kind !== b.kind) return false
  if (a.kind === "stage" && b.kind === "stage") return a.stage === b.stage
  if (a.kind === "label" && b.kind === "label") return a.labelId === b.labelId
  return true
}

export function inFolder(fit: Fit, folder: Folder): boolean {
  if (folder.kind === "hidden") return fit.hiddenAt !== null
  if (fit.hiddenAt !== null) return false
  switch (folder.kind) {
    case "inbox":
      return fit.stage === null
    case "starred":
      return fit.starredAt !== null
    case "all":
      return true
    case "stage":
      return fit.stage === folder.stage
    case "label":
      return fit.labelIds.includes(folder.labelId)
  }
}

export function folderTitle(folder: Folder, labels: Array<Label>): string {
  switch (folder.kind) {
    case "inbox":
      return "Inbox"
    case "starred":
      return "Starred"
    case "all":
      return "All jobs"
    case "hidden":
      return "Hidden"
    case "stage":
      return stageLabels[folder.stage]
    case "label":
      return (
        labels.find((label) => label.id === folder.labelId)?.name ?? "Label"
      )
  }
}

export function folderEmptyMessage(folder: Folder, query: string) {
  if (query)
    return {
      title: "No matching jobs",
      description: `Nothing here matches “${query}”. Try a company or job title.`,
    }
  switch (folder.kind) {
    case "inbox":
      return {
        title: "Inbox zero",
        description:
          "Every job is triaged. New matches land here as jobs are screened.",
      }
    case "hidden":
      return {
        title: "Nothing hidden",
        description: "Jobs you hide stay here and never return to the inbox.",
      }
    case "starred":
      return {
        title: "No starred jobs",
        description: "Star jobs to find them quickly.",
      }
    default:
      return {
        title: "No jobs here",
        description: "Move jobs here from the inbox.",
      }
  }
}

/** Folder as a string, e.g. "stage:applied", for select values. */
export const encodeFolder = (folder: Folder) =>
  folder.kind === "stage"
    ? `stage:${folder.stage}`
    : folder.kind === "label"
      ? `label:${folder.labelId}`
      : folder.kind

/** Inverse of {@link encodeFolder}. */
export function decodeFolder(value: string): Folder {
  const separator = value.indexOf(":")
  const kind = separator === -1 ? value : value.slice(0, separator)
  const arg = value.slice(separator + 1)
  if (kind === "stage") return { kind: "stage", stage: arg as Stage }
  if (kind === "label") return { kind: "label", labelId: arg }
  return { kind: kind as "inbox" | "starred" | "all" | "hidden" }
}
