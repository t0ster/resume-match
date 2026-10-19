import type { ClassifierId } from "@/packages/classify";

/** Labels of the classifiers the viewer can run per job. */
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
  "seniority-fit": {
    label: "Seniority fit",
    description: "Fit of the resume's level to the job's level; low when under- or overqualified",
  },
} as const satisfies Record<ClassifierId, { label: string; description: string }>;
