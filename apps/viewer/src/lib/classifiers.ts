/** Classifiers the viewer can run per job; each writes `<job>/<id>.json`. */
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
} as const;

export type ClassifierId = keyof typeof classifiers;

/** Content of `<job>/<classifier>.json`: a 0–1 score, plus per-aspect scores when rated. */
export interface ClassifierResult {
  score: number;
  aspects?: Record<string, { score: number }>;
}
