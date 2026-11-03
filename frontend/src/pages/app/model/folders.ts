import type { Stage } from "@repo/backend/job-search/schema"
import { stageLabels, stages } from "./display"
import type { JobListItem, SavedLabel } from "./types"

/** Sidebar destinations; every folder except "trash" excludes trashed jobs. */
export type Folder =
  | { kind: "inbox" }
  | { kind: "starred" }
  | { kind: "archive" }
  | { kind: "all" }
  | { kind: "trash" }
  | { kind: "stage"; stage: Stage }
  | { kind: "label"; labelId: SavedLabel["id"] }

export function sameFolder(a: Folder, b: Folder): boolean {
  if (a.kind === "stage" && b.kind === "stage") return a.stage === b.stage
  if (a.kind === "label" && b.kind === "label") return a.labelId === b.labelId
  return a.kind === b.kind
}

export function inFolder(item: JobListItem, folder: Folder): boolean {
  if (folder.kind === "trash") return item.trashed
  if (item.trashed) return false
  switch (folder.kind) {
    case "inbox":
      return item.stage === null && !item.archived
    case "archive":
      return item.archived
    case "starred":
      return item.starred
    case "all":
      return true
    case "stage":
      return item.stage === folder.stage
    case "label":
      return item.labelIds.includes(folder.labelId)
  }
}

/** Jobs in a folder: all of them, and those not yet seen. */
export interface FolderCount {
  total: number
  unseen: number
}

export function folderCount(
  jobList: ReadonlyArray<JobListItem>,
  folder: Folder
): FolderCount {
  const inTarget = jobList.filter((item) => inFolder(item, folder))
  return {
    total: inTarget.length,
    unseen: inTarget.filter((item) => !item.seen).length,
  }
}

export function folderTitle(
  folder: Folder,
  labels: ReadonlyArray<SavedLabel> = []
): string {
  switch (folder.kind) {
    case "inbox":
      return "Inbox"
    case "starred":
      return "Starred"
    case "archive":
      return "Archive"
    case "all":
      return "All jobs"
    case "trash":
      return "Trash"
    case "stage":
      return stageLabels[folder.stage]
    case "label":
      return (
        labels.find((label) => label.id === folder.labelId)?.name ?? "Label"
      )
  }
}

export function folderEmptyMessage(folder: Folder, query: string) {
  if (query.trim())
    return {
      title: "No matching jobs",
      description: `Nothing here matches “${query.trim()}”. Try a company or job title.`,
    }
  switch (folder.kind) {
    case "label":
      return {
        title: "No labeled jobs",
        description: "Jobs with this label appear here.",
      }
    case "inbox":
      return {
        title: "Inbox zero",
        description: "No untriaged jobs for this resume.",
      }
    case "archive":
      return {
        title: "No archived jobs",
        description: "Archived jobs are out of the Inbox but kept here.",
      }
    case "trash":
      return {
        title: "Trash is empty",
        description: "Jobs stay here until you restore or delete them.",
      }
    case "starred":
      return {
        title: "No starred jobs",
        description: "Starred jobs appear here.",
      }
    default:
      return {
        title: "No jobs here",
        description: "Jobs in this stage appear here.",
      }
  }
}

/** Every folder in sidebar order. */
export const folders: ReadonlyArray<Folder> = [
  { kind: "inbox" },
  { kind: "starred" },
  { kind: "archive" },
  { kind: "trash" },
  { kind: "all" },
  ...stages.map((stage) => ({ kind: "stage" as const, stage })),
]

/** Folder as a string, e.g. "stage:applied", for select values. */
export const encodeFolder = (folder: Folder) =>
  folder.kind === "stage"
    ? `stage:${folder.stage}`
    : folder.kind === "label"
      ? `label:${folder.labelId}`
      : folder.kind

/** Inverse of {@link encodeFolder}; undefined for unknown values. */
export function decodeFolder(
  value: string,
  labels: ReadonlyArray<SavedLabel> = []
): Folder | undefined {
  const label = labels.find((entry) => `label:${entry.id}` === value)
  if (label) return { kind: "label", labelId: label.id }
  return folders.find((folder) => encodeFolder(folder) === value)
}
