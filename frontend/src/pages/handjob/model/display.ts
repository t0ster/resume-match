/** Display names and colors for model values. */
import type { EmploymentType, LabelColor, LocationType, Stage } from "./types"

export const stageLabels: Record<Stage, string> = {
  applied: "Applied",
  interviewing: "Interviewing",
  offer: "Offer",
  accepted: "Accepted",
  rejected: "Rejected",
  withdrawn: "Withdrawn",
}

export const employmentTypeLabels: Record<EmploymentType, string> = {
  full_time: "Full-time",
  part_time: "Part-time",
  contractor: "Contract",
  temporary: "Temporary",
  intern: "Internship",
  volunteer: "Volunteer",
  per_diem: "Per diem",
  other: "Other",
}

export const locationTypeLabels: Record<LocationType, string> = {
  telecommute: "Remote",
  onsite: "Office",
  hybrid: "Hybrid",
}

/** Tailwind classes per label color: a dot and a soft chip. */
export const labelColorClasses: Record<
  LabelColor,
  { dot: string; chip: string }
> = {
  red: { dot: "bg-red-500", chip: "bg-red-500/10 text-red-700" },
  amber: { dot: "bg-amber-500", chip: "bg-amber-500/15 text-amber-800" },
  emerald: {
    dot: "bg-emerald-500",
    chip: "bg-emerald-500/10 text-emerald-700",
  },
  sky: { dot: "bg-sky-500", chip: "bg-sky-500/10 text-sky-700" },
  violet: { dot: "bg-violet-500", chip: "bg-violet-500/10 text-violet-700" },
  pink: { dot: "bg-pink-500", chip: "bg-pink-500/10 text-pink-700" },
  zinc: { dot: "bg-zinc-500", chip: "bg-zinc-500/10 text-zinc-700" },
}
