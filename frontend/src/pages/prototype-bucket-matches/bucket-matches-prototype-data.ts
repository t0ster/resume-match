import type { Assessment, Job, Match, Resume } from "../dev-triage/model/types"

/** Fictional resume content and scores, only for comparing bucket match layouts. */
export const prototypeResumes = [
  {
    id: "original",
    title: "Original",
    description: "General engineering resume",
    status: "ready",
    structured: {
      lines: [
        {
          id: "L1",
          text: "Built Python services and REST APIs for a B2B product.",
        },
        { id: "L2", text: "Used JavaScript and React for internal tools." },
        {
          id: "L3",
          text: "Designed PostgreSQL schemas and tuned API queries.",
        },
        { id: "L4", text: "Worked with a team of five engineers." },
      ],
    },
  },
  {
    id: "python",
    title: "Python-focused",
    description: "Derived from Original · Oct 24",
    status: "ready",
    structured: {
      lines: [
        {
          id: "L1",
          text: "Shipped Python and FastAPI services from 2020–2026.",
        },
        {
          id: "L2",
          text: "Collaborated on a TypeScript client; ownership not stated.",
        },
        {
          id: "L3",
          text: "Owned REST APIs, PostgreSQL schemas and query tuning.",
        },
        {
          id: "L4",
          text: "Mentored three engineers and led weekly design reviews.",
        },
      ],
    },
  },
  {
    id: "typescript",
    title: "TypeScript-focused",
    description: "Derived from Original · Oct 25",
    status: "ready",
    structured: {
      lines: [
        { id: "L1", text: "Maintained Python scripts for internal reporting." },
        {
          id: "L2",
          text: "Owned production TypeScript services and React clients since 2021.",
        },
        { id: "L3", text: "Designed typed REST APIs backed by PostgreSQL." },
        { id: "L4", text: "Led a team of five and introduced design reviews." },
      ],
    },
  },
  {
    id: "latest",
    title: "Latest edit",
    description: "Derived from Python-focused · just now",
    status: "ready",
    structured: { lines: [] },
  },
] satisfies Array<Resume & { title: string; description: string }>

const criterions = [
  {
    id: "C1",
    description: "3+ years shipping production Python / FastAPI services",
    importance: "required",
  },
  {
    id: "C2",
    description: "Comfortable owning production TypeScript applications",
    importance: "required",
  },
  {
    id: "C3",
    description: "Experience designing REST APIs and PostgreSQL schemas",
    importance: "required",
  },
  {
    id: "C4",
    description: "Mentoring engineers and leading technical discussions",
    importance: "preferred",
  },
] satisfies NonNullable<Job["structured"]>["criterions"]

/** Two postings keep job selection distinct from resume selection in the prototype. */
export const prototypeJobs: Array<Job & { professionalism: number }> = [
  {
    id: "fans-api",
    title: "Senior Full-Stack Engineer (Python + TypeScript)",
    company: "Fans API",
    url: "https://example.com",
    datePosted: "2026-10-24T17:58:00Z",
    lastFetchedAt: "2026-10-25T08:00:00Z",
    offline: false,
    markdown: "",
    salary: { level: 4, maxLevel: 4 },
    employmentType: "full_time",
    locationTypes: ["telecommute"],
    candidateCountries: ["WORLDWIDE"],
    structured: { criterions },
    professionalism: 86,
  },
  {
    id: "northstar",
    title: "Senior Backend Engineer",
    company: "Northstar",
    url: "https://example.com",
    datePosted: "2026-10-23T09:00:00Z",
    lastFetchedAt: "2026-10-25T08:00:00Z",
    offline: false,
    markdown: "",
    salary: { min: 5000, max: 6500, currency: "USD", period: "month" },
    employmentType: "contractor",
    locationTypes: ["telecommute"],
    candidateCountries: ["EUROPE"],
    structured: {
      criterions: criterions.map((criterion) =>
        criterion.id === "C2"
          ? { ...criterion, importance: "preferred" }
          : criterion
      ),
    },
    professionalism: 91,
  },
]

type PrototypeEvaluation =
  | { status: "not_evaluated" | "processing" }
  | { status: "ready"; match: Match; cv: number; seniority: number }

const assessmentExamples: Partial<
  Record<
    string,
    Array<{
      assessment: Assessment
      reason: string
      question?: string
    }>
  >
> = {
  original: [
    {
      assessment: "unknown",
      reason:
        "Python services are stated, but neither duration nor FastAPI is evidenced.",
      question:
        "How long have you shipped Python services, and have you used FastAPI?",
    },
    {
      assessment: "unknown",
      reason:
        "JavaScript is evidenced; production TypeScript ownership is not.",
      question: "Have you owned a TypeScript application in production?",
    },
    {
      assessment: "met",
      reason:
        "Explicit evidence of REST APIs, PostgreSQL schemas and query tuning.",
    },
    {
      assessment: "unknown",
      reason:
        "Team membership does not establish mentoring or technical leadership.",
      question: "Have you mentored engineers or led design discussions?",
    },
  ],
  python: [
    {
      assessment: "met",
      reason:
        "Six years shipping Python and FastAPI services are explicitly stated.",
    },
    {
      assessment: "unknown",
      reason:
        "TypeScript collaboration is stated; application ownership is unclear.",
      question: "What parts of the TypeScript application did you own?",
    },
    {
      assessment: "met",
      reason:
        "Direct ownership of REST APIs, PostgreSQL schemas and query tuning.",
    },
    {
      assessment: "met",
      reason: "Mentored three engineers and led weekly design reviews.",
    },
  ],
  typescript: [
    {
      assessment: "unknown",
      reason:
        "Internal Python scripts do not establish three years shipping production services.",
      question: "Have you shipped Python web services beyond internal scripts?",
    },
    {
      assessment: "met",
      reason:
        "Production TypeScript services and React clients owned since 2021.",
    },
    {
      assessment: "met",
      reason: "Designed typed REST APIs backed by PostgreSQL.",
    },
    {
      assessment: "met",
      reason: "Led five engineers and introduced design reviews.",
    },
  ],
}

/** Explicit missing states never borrow another resume's scores or evidence. */
export function prototypeEvaluation(
  jobId: string,
  resumeId: string
): PrototypeEvaluation {
  if (resumeId === "latest")
    return { status: jobId === "northstar" ? "processing" : "not_evaluated" }
  const examples = assessmentExamples[resumeId]
  if (!examples) return { status: "not_evaluated" }
  const scores =
    jobId === "northstar"
      ? { original: [62, 78], python: [94, 96], typescript: [70, 89] }
      : { original: [58, 76], python: [83, 92], typescript: [89, 94] }
  const [cv, seniority] =
    resumeId === "python"
      ? scores.python
      : resumeId === "typescript"
        ? scores.typescript
        : scores.original
  return {
    status: "ready",
    cv,
    seniority,
    match: {
      status: "ready",
      asOf: "2026-10",
      criterionAssessments: examples.map((example, index) => ({
        criterionId: `C${index + 1}`,
        assessment: example.assessment,
        resumeEvidenceIds: [`L${index + 1}`],
        reason: example.reason,
        ...(example.question ? { followUpQuestion: example.question } : {}),
      })),
    },
  }
}
