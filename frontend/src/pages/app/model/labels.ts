import type { SavedLabel } from "./types"

/**
 * Label colors use the same dot and chip presentation as the reference page. `swatch` is the dot
 * colour kept in the radio's checked state, which otherwise forces the primary fill.
 */
export const labelColorClasses: Record<
  SavedLabel["color"],
  { dot: string; chip: string; swatch: string }
> = {
  red: {
    dot: "bg-red-500",
    chip: "bg-red-500/10 text-red-700",
    swatch: "data-checked:bg-red-500 dark:data-checked:bg-red-500",
  },
  amber: {
    dot: "bg-amber-500",
    chip: "bg-amber-500/15 text-amber-800",
    swatch: "data-checked:bg-amber-500 dark:data-checked:bg-amber-500",
  },
  emerald: {
    dot: "bg-emerald-500",
    chip: "bg-emerald-500/10 text-emerald-700",
    swatch: "data-checked:bg-emerald-500 dark:data-checked:bg-emerald-500",
  },
  sky: {
    dot: "bg-sky-500",
    chip: "bg-sky-500/10 text-sky-700",
    swatch: "data-checked:bg-sky-500 dark:data-checked:bg-sky-500",
  },
  violet: {
    dot: "bg-violet-500",
    chip: "bg-violet-500/10 text-violet-700",
    swatch: "data-checked:bg-violet-500 dark:data-checked:bg-violet-500",
  },
  pink: {
    dot: "bg-pink-500",
    chip: "bg-pink-500/10 text-pink-700",
    swatch: "data-checked:bg-pink-500 dark:data-checked:bg-pink-500",
  },
  zinc: {
    dot: "bg-zinc-500",
    chip: "bg-zinc-500/10 text-zinc-700",
    swatch: "data-checked:bg-zinc-500 dark:data-checked:bg-zinc-500",
  },
}
