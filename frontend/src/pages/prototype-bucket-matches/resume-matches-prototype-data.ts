import type {
  Assessment,
  Job,
  Match,
  Resume as LegacyResumeVersion,
} from "../dev-triage/model/types"

/** Fictional versions; the legacy renderer's Resume type represents one document version. */
const prototypeResumeVersions = [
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
] satisfies Array<LegacyResumeVersion & { title: string; description: string }>

/** Each resume groups an original version and tailored versions for one job seeker. */
export const prototypeResumes = [
  {
    id: "backend",
    title: "Backend engineer",
    versions: prototypeResumeVersions,
  },
  {
    id: "fullstack",
    title: "Full-stack engineer",
    versions: prototypeResumeVersions
      .filter(
        (resume) => resume.id === "original" || resume.id === "typescript"
      )
      .map((resume) => ({ ...resume, id: `fullstack-${resume.id}` })),
  },
] as const

/** A titled resume containing its document versions. */
export type PrototypeResume = (typeof prototypeResumes)[number]

/** One concrete document version whose evidence can be matched against a job. */
export type PrototypeResumeVersion = (typeof prototypeResumeVersions)[number]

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

/** Fans API appears in both resume views; triage always belongs to the shared job. */
export const prototypeJobs: Array<
  Job & {
    professionalism: number
    resumeIds: ReadonlyArray<PrototypeResume["id"]>
  }
> = [
  {
    id: "fans-api",
    title: "Senior Full-Stack Engineer (Python + TypeScript)",
    company: "Fans API",
    url: "https://example.com",
    datePosted: "2026-10-24T17:58:00Z",
    lastFetchedAt: "2026-10-25T08:00:00Z",
    offline: false,
    markdown:
      "# Senior Full-Stack Engineer\n\nBuild a creator analytics product with Python, FastAPI, TypeScript and React. Own features from API design to production delivery.\n\n## Requirements\n\n- 3+ years shipping Python / FastAPI services\n- Comfortable owning production TypeScript applications\n- REST API design and PostgreSQL schema experience\n- Mentoring and technical discussions are a plus\n\nRemote worldwide. Full-time. Published compensation is in the source's highest salary band.",
    salary: { level: 4, maxLevel: 4 },
    employmentType: "full_time",
    locationTypes: ["telecommute"],
    candidateCountries: ["WORLDWIDE"],
    structured: { criterions },
    professionalism: 86,
    resumeIds: ["backend", "fullstack"],
  },
  {
    id: "northstar",
    title: "Senior Backend Engineer",
    company: "Northstar",
    url: "https://example.com",
    datePosted: "2026-10-23T09:00:00Z",
    lastFetchedAt: "2026-10-25T08:00:00Z",
    offline: false,
    markdown:
      "# Senior Backend Engineer\n\nHelp Northstar develop reliable Python services and data APIs. Work with product engineers on PostgreSQL schemas, performance and production reliability.\n\n## Requirements\n\n- 3+ years shipping Python / FastAPI services\n- REST API design and PostgreSQL schema experience\n- TypeScript experience is preferred\n- Mentoring and technical discussion experience is a plus\n\nRemote in Europe. Contract. $5,000–$6,500 per month.",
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
    resumeIds: ["backend"],
  },
  {
    id: "pixelworks",
    title: "Full-Stack Product Engineer",
    company: "Pixelworks",
    url: "https://example.com",
    datePosted: "2026-10-22T09:00:00Z",
    lastFetchedAt: "2026-10-25T08:00:00Z",
    offline: false,
    markdown:
      "# Full-Stack Product Engineer\n\nBuild product features across our Python API and TypeScript application. Collaborate with designers and engineers from idea through deployment.\n\n## Requirements\n\n- 3+ years shipping Python / FastAPI services\n- Production TypeScript application ownership\n- REST APIs and PostgreSQL\n- Mentoring and design discussions are a plus\n\nRemote worldwide. Full-time. $4,500–$6,000 per month.",
    salary: { min: 4500, max: 6000, currency: "USD", period: "month" },
    employmentType: "full_time",
    locationTypes: ["telecommute"],
    candidateCountries: ["WORLDWIDE"],
    structured: { criterions },
    professionalism: 88,
    resumeIds: ["fullstack"],
  },
]

type PrototypeVersionEvaluation =
  | { status: "not_evaluated" | "processing" }
  | {
      status: "ready"
      match: Match
      cv: number
      seniority: number
      matchScore: number
    }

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

/** Highest ready score across one resume's versions; pending only when none are ready. */
export function prototypeBestVersionEvaluation(
  jobId: string,
  resume: PrototypeResume
) {
  let best:
    | Exclude<PrototypeVersionEvaluation, { status: "ready" }>
    | (Extract<PrototypeVersionEvaluation, { status: "ready" }> & {
        version: PrototypeResumeVersion
      }) = { status: "not_evaluated" }
  for (const version of resume.versions) {
    const evaluation = prototypeVersionEvaluation(jobId, version.id)
    if (
      evaluation.status === "ready"
        ? best.status !== "ready" || evaluation.matchScore > best.matchScore
        : evaluation.status === "processing" && best.status !== "ready"
    )
      best =
        evaluation.status === "ready" ? { ...evaluation, version } : evaluation
  }
  return best
}

/** Explicit missing states never borrow another version's scores or evidence. */
export function prototypeVersionEvaluation(
  jobId: string,
  versionId: string
): PrototypeVersionEvaluation {
  const fullstackVersion =
    versionId === "fullstack-original" || versionId === "fullstack-typescript"
  if (
    (fullstackVersion && jobId === "northstar") ||
    (!fullstackVersion && jobId === "pixelworks")
  )
    return { status: "not_evaluated" }
  if (versionId === "latest")
    return { status: jobId === "northstar" ? "processing" : "not_evaluated" }
  const assessmentId =
    versionId === "fullstack-original"
      ? "original"
      : versionId === "fullstack-typescript"
        ? "typescript"
        : versionId
  const examples = assessmentExamples[assessmentId]
  if (!examples) return { status: "not_evaluated" }
  // Mock combined scores only; the backend formula is deliberately not defined here.
  const scores =
    jobId === "northstar"
      ? { original: [62, 78, 55], python: [94, 96, 91], typescript: [70, 89, 76] }
      : { original: [58, 76, 51], python: [83, 92, 82], typescript: [89, 94, 87] }
  const [cv, seniority, matchScore] =
    assessmentId === "python"
      ? scores.python
      : assessmentId === "typescript"
        ? scores.typescript
        : scores.original
  return {
    status: "ready",
    cv,
    seniority,
    matchScore,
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
