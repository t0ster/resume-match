import type { ClassifierId } from "@/packages/usecase-v0";

/** Labels of the classifiers the viewer can run per job; each writes `<job>/<id>.json`. */
export const classifiers = {
  "professionalism-aspects": {
    label: "Professionalism (7 aspects)",
    description: "Average of seven job description aspects",
  },
  professionalism: {
    label: "Professionalism (overall)",
    description: "One holistic job description score",
  },
  "cv-relevance": {
    label: "CV relevance",
    description: "Documented relevance of resume.md to the job",
  },
} as const satisfies Record<ClassifierId, { label: string; description: string }>;
