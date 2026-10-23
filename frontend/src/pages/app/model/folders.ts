import type { JobListEntry, Stage } from "@repo/backend/api/client"
import { stageLabels, stages } from "./display"

/** Sidebar destinations; every folder except "hidden" excludes hidden jobs. */
export type Folder =
  | { kind: "inbox" }
  | { kind: "starred" }
  | { kind: "all" }
  | { kind: "hidden" }
  | { kind: "stage"; stage: Stage }

export function sameFolder(a: Folder, b: Folder): boolean {
  if (a.kind === "stage" && b.kind === "stage") return a.stage === b.stage
  return a.kind === b.kind
}

export function inFolder(entry: JobListEntry, folder: Folder): boolean {
  if (folder.kind === "hidden") return entry.hiddenAt !== null
  if (entry.hiddenAt !== null) return false
  switch (folder.kind) {
    case "inbox":
      return entry.stage === null
    case "starred":
      return entry.starredAt !== null
    case "all":
      return true
    case "stage":
      return entry.stage === folder.stage
  }
}

/** Jobs in a folder: all of them, and those not yet seen. */
export interface FolderCount {
  total: number
  unseen: number
}

export function folderCount(
  jobList: ReadonlyArray<JobListEntry>,
  folder: Folder
): FolderCount {
  const inTarget = jobList.filter((entry) => inFolder(entry, folder))
  return {
    total: inTarget.length,
    unseen: inTarget.filter((entry) => !entry.seenAt).length,
  }
}

export function folderTitle(folder: Folder): string {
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
  }
}

export function folderEmptyMessage(folder: Folder, query: string) {
  if (query.trim())
    return {
      title: "No matching jobs",
      description: `Nothing here matches “${query.trim()}”. Try a company or job title.`,
    }
  switch (folder.kind) {
    case "inbox":
      return {
        title: "Inbox zero",
        description: "No untriaged jobs for this resume.",
      }
    case "hidden":
      return {
        title: "Nothing hidden",
        description: "Hidden jobs stay here and never return to the inbox.",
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
  { kind: "all" },
  { kind: "hidden" },
  ...stages.map((stage) => ({ kind: "stage" as const, stage })),
]

/** Folder as a string, e.g. "stage:applied", for select values. */
export const encodeFolder = (folder: Folder) =>
  folder.kind === "stage" ? `stage:${folder.stage}` : folder.kind

/** Inverse of {@link encodeFolder}; undefined for unknown values. */
export function decodeFolder(value: string): Folder | undefined {
  return folders.find((folder) => encodeFolder(folder) === value)
}
