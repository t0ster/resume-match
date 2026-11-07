import type { SavedLabel } from "./types"

/**
 * Label colors use the same dot and chip presentation as the reference page.
 */
export const labelColorClasses: Record<
  SavedLabel["color"],
  { dot: string; chip: string }
> = {
  red: {
    dot: "bg-red-500",
    chip: "bg-red-500/10 text-red-700",
  },
  amber: {
    dot: "bg-amber-500",
    chip: "bg-amber-500/15 text-amber-800",
  },
  emerald: {
    dot: "bg-emerald-500",
    chip: "bg-emerald-500/10 text-emerald-700",
  },
  sky: {
    dot: "bg-sky-500",
    chip: "bg-sky-500/10 text-sky-700",
  },
  violet: {
    dot: "bg-violet-500",
    chip: "bg-violet-500/10 text-violet-700",
  },
  pink: {
    dot: "bg-pink-500",
    chip: "bg-pink-500/10 text-pink-700",
  },
  zinc: {
    dot: "bg-zinc-500",
    chip: "bg-zinc-500/10 text-zinc-700",
  },
}
