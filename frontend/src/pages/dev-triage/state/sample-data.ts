import { DateTime } from "effect"
import type {
  Assessment,
  CriterionAssessment,
  Job,
  JobListEntry,
  Label,
  ResumeBucket,
  StructuredJob,
  Triage,
} from "../model/types"

/** In-memory sample data until a triage API exists. */

const now = DateTime.nowUnsafe()
const ago = (hours: number) => DateTime.subtract(now, { hours })

export const sampleLabels: Array<Label> = [
  { id: "label-dream", name: "Dream company", color: "violet" },
  { id: "label-referral", name: "Referral", color: "emerald" },
  { id: "label-salary", name: "Ask salary", color: "amber" },
  { id: "label-relocation", name: "Relocation", color: "sky" },
]

function lines(texts: Array<string>) {
  return texts.map((text, index) => ({ id: `L${index + 1}`, text }))
}

export const sampleResumeBuckets: Array<ResumeBucket> = [
  {
    id: "resume-backend",
    title: "Backend engineer",
    original: {
      id: "resume-backend",
      status: "ready",
      structured: {
        lines: lines([
          "# Alex Example",
          "Senior backend engineer · Kyiv, Ukraine · English C1",
          "## Experience",
          "### Staff Engineer — Northwind Labs",
          "2022-03 – present",
          "Designed a TypeScript and Bun event pipeline processing 40M call transcripts a month.",
          "Led a team of 5 engineers; introduced code review standards and on-call rotation.",
          "Migrated batch jobs to durable workflows on Restate, cutting failure recovery from hours to minutes.",
          "Owned PostgreSQL schema design and query tuning for multi-tenant analytics.",
          "### Senior Python Developer — Grammarly",
          "2018-06 – 2022-02",
          "Built Python and Django services behind the editor's suggestion API (p99 < 80 ms).",
          "Ran services on AWS (ECS, SQS, RDS) with Terraform.",
          "Mentored 3 junior engineers.",
          "### Software Engineer — EPAM",
          "2015-09 – 2018-05",
          "Developed REST APIs in Node.js and Express for retail clients.",
          "## Skills",
          "TypeScript, Node.js, Bun, Python, PostgreSQL, Redis, Kafka, AWS, Docker, Kubernetes",
          "## Education",
          "MSc Computer Science, Kyiv Polytechnic Institute, 2015",
        ]),
      },
    },
  },
  {
    id: "resume-fullstack",
    title: "Full-stack (React)",
    original: {
      id: "resume-fullstack",
      status: "ready",
      structured: {
        lines: lines([
          "# Alex Example",
          "Full-stack engineer · Kyiv, Ukraine · English C1",
          "## Experience",
          "### Staff Engineer — Northwind Labs",
          "2022-03 – present",
          "Built the customer analytics UI in React and TanStack Query, used by 300+ contact centers.",
          "Designed TypeScript APIs and a shared typed client for the web app.",
          "### Senior Python Developer — Grammarly",
          "2018-06 – 2022-02",
          "Shipped editor features end to end, from Django services to React components.",
          "## Skills",
          "React, TypeScript, Next.js, TanStack, Tailwind CSS, Node.js, PostgreSQL",
        ]),
      },
    },
  },
]

function structured(
  ...items: Array<[description: string, importance?: "preferred"]>
): StructuredJob {
  return {
    criterions: items.map(([description, importance], index) => ({
      id: `C${index + 1}`,
      description,
      importance: importance ?? "required",
    })),
  }
}

function m(
  assessment: Assessment,
  resumeEvidenceIds: Array<string>,
  reason: string,
  followUpQuestion?: string
): Omit<CriterionAssessment, "criterionId"> {
  return { assessment, resumeEvidenceIds, reason, followUpQuestion }
}

function assessments(
  ...items: Array<Omit<CriterionAssessment, "criterionId">>
): Array<CriterionAssessment> {
  return items.map((item, index) => ({ ...item, criterionId: `C${index + 1}` }))
}

function posting(
  title: string,
  company: string,
  about: string,
  requirements: Array<string>,
  offer: Array<string>
) {
  return [
    `# ${title}`,
    "",
    company,
    "",
    "## About the role",
    "",
    about,
    "",
    "## Requirements",
    "",
    ...requirements.map((item) => `- ${item}`),
    "",
    "## We offer",
    "",
    ...offer.map((item) => `- ${item}`),
  ].join("\n")
}

const standardOffer = [
  "Paid vacation and sick leave",
  "Flexible schedule",
  "Budget for courses and conferences",
]

const sampleJobs: Array<Job> = [
  {
    id: "djinni:853571",
    title: "Senior Backend Engineer (TypeScript)",
    company: "Preply",
    url: "https://djinni.co/jobs/853571/",
    datePosted: ago(3),
    lastFetchedAt: ago(1),
    offline: false,
    employmentType: "full_time",
    locationTypes: ["telecommute"],
    candidateCountries: ["EUROPE"],
    salary: { min: 6000, max: 7500, currency: "USD", period: "month" },
    structured: structured(
      ["5+ years of backend development"],
      ["Strong TypeScript and Node.js"],
      ["Experience with PostgreSQL at scale"],
      ["Event-driven architecture (Kafka or similar)"],
      ["Upper-intermediate English or better"],
      ["Experience in EdTech", "preferred"]
    ),
    markdown: posting(
      "Senior Backend Engineer (TypeScript)",
      "Preply",
      "Join the Payments platform team that moves money between 50,000 tutors and their students. You will design services that are fast, observable and easy to change.",
      [
        "5+ years of backend development",
        "Strong TypeScript and Node.js",
        "Experience with PostgreSQL at scale",
        "Event-driven architecture (Kafka or similar)",
        "Upper-intermediate English or better",
        "Nice to have: experience in EdTech",
      ],
      [...standardOffer, "Free Preply lessons"]
    ),
  },
  {
    id: "djinni:853148",
    title: "Staff Software Engineer, Platform",
    company: "Grammarly",
    url: "https://djinni.co/jobs/853148/",
    datePosted: ago(9),
    lastFetchedAt: ago(2),
    offline: false,
    employmentType: "full_time",
    locationTypes: ["hybrid", "telecommute"],
    candidateCountries: ["UA", "PL", "DE"],
    salary: null,
    structured: structured(
      ["8+ years of software engineering"],
      ["Technical leadership across teams"],
      ["Distributed systems design"],
      ["Python or Java in production"],
      ["Kubernetes operations", "preferred"]
    ),
    markdown: posting(
      "Staff Software Engineer, Platform",
      "Grammarly",
      "Shape the platform that serves 30 million daily users. You will set technical direction for three teams and own the reliability of core services.",
      [
        "8+ years of software engineering",
        "Technical leadership across teams",
        "Distributed systems design",
        "Python or Java in production",
        "Nice to have: Kubernetes operations",
      ],
      [...standardOffer, "Equity"]
    ),
  },
  {
    id: "djinni:852463",
    title: "Fullstack Developer (React / Node.js)",
    company: "Production",
    url: "https://djinni.co/jobs/852463/",
    datePosted: ago(30),
    lastFetchedAt: ago(5),
    offline: false,
    employmentType: "full_time",
    locationTypes: ["onsite"],
    candidateCountries: ["UA"],
    salary: { min: 1000, max: 1500, currency: "USD", period: "month" },
    structured: structured(
      ["2+ years of commercial development"],
      ["React and Node.js"],
      ["Work from the Chernivtsi office"],
      ["English B1"]
    ),
    markdown: posting(
      "Fullstack Developer (React / Node.js)",
      "Production",
      "We are growing the team behind our in-house CRM that automates the company's business processes.",
      [
        "2+ years of commercial development",
        "React and Node.js",
        "Work from the Chernivtsi office",
        "English B1",
      ],
      standardOffer
    ),
  },
  {
    id: "djinni:851574",
    title: "Senior Python Engineer",
    company: "MacPaw",
    url: "https://djinni.co/jobs/851574/",
    datePosted: ago(28),
    lastFetchedAt: ago(4),
    offline: false,
    employmentType: "full_time",
    locationTypes: ["hybrid"],
    candidateCountries: ["UA"],
    salary: { min: 5000, max: 6500, currency: "USD", period: "month" },
    structured: structured(
      ["4+ years with Python"],
      ["Django or FastAPI"],
      ["AWS in production"],
      ["Experience with macOS products", "preferred"]
    ),
    markdown: posting(
      "Senior Python Engineer",
      "MacPaw",
      "Build the backend for Setapp, a subscription service with 240+ Mac and iOS apps.",
      [
        "4+ years with Python",
        "Django or FastAPI",
        "AWS in production",
        "Nice to have: experience with macOS products",
      ],
      [...standardOffer, "Office in Kyiv with shelter"]
    ),
  },
  {
    id: "djinni:850912",
    title: "Engineering Manager, Data",
    company: "Ajax Systems",
    url: "https://djinni.co/jobs/850912/",
    datePosted: ago(52),
    lastFetchedAt: ago(6),
    offline: false,
    employmentType: "full_time",
    locationTypes: ["onsite", "hybrid"],
    candidateCountries: ["UA"],
    salary: null,
    structured: structured(
      ["3+ years managing engineering teams"],
      ["Data platform experience (Spark, Airflow)"],
      ["Hiring and growing engineers"],
      ["Hardware or IoT background", "preferred"]
    ),
    markdown: posting(
      "Engineering Manager, Data",
      "Ajax Systems",
      "Lead the team that turns telemetry from 3 million security devices into product insight.",
      [
        "3+ years managing engineering teams",
        "Data platform experience (Spark, Airflow)",
        "Hiring and growing engineers",
        "Nice to have: hardware or IoT background",
      ],
      standardOffer
    ),
  },
  {
    id: "djinni:850455",
    title: "Backend Developer (Go)",
    company: "Monobank",
    url: "https://djinni.co/jobs/850455/",
    datePosted: ago(70),
    lastFetchedAt: ago(8),
    offline: true,
    employmentType: "full_time",
    locationTypes: ["onsite"],
    candidateCountries: ["UA"],
    salary: null,
    structured: structured(
      ["3+ years with Go"],
      ["High-load systems"],
      ["PostgreSQL"]
    ),
    markdown: posting(
      "Backend Developer (Go)",
      "Monobank",
      "Build card processing services handling thousands of transactions per second.",
      ["3+ years with Go", "High-load systems", "PostgreSQL"],
      standardOffer
    ),
  },
  {
    id: "djinni:849877",
    title: "Senior Node.js Engineer",
    company: "Wix",
    url: "https://djinni.co/jobs/849877/",
    datePosted: ago(96),
    lastFetchedAt: ago(10),
    offline: false,
    employmentType: "full_time",
    locationTypes: ["hybrid"],
    candidateCountries: ["UA", "PL"],
    salary: { min: 5500, max: 7000, currency: "USD", period: "month" },
    structured: structured(
      ["5+ years with Node.js"],
      ["Microservices"],
      ["Testing culture (unit, integration)"],
      ["GraphQL", "preferred"]
    ),
    markdown: posting(
      "Senior Node.js Engineer",
      "Wix",
      "Work on Wix Stores, powering 700,000 online shops.",
      [
        "5+ years with Node.js",
        "Microservices",
        "Testing culture (unit, integration)",
        "Nice to have: GraphQL",
      ],
      standardOffer
    ),
  },
  {
    id: "djinni:849102",
    title: "Lead Backend Engineer",
    company: "Reface",
    url: "https://djinni.co/jobs/849102/",
    datePosted: ago(140),
    lastFetchedAt: ago(12),
    offline: false,
    employmentType: "contractor",
    locationTypes: ["telecommute"],
    candidateCountries: ["WORLDWIDE"],
    salary: { min: 7000, max: 9000, currency: "USD", period: "month" },
    structured: structured(
      ["Led a backend team of 3+"],
      ["Python and asyncio"],
      ["ML model serving", "preferred"],
      ["GCP"]
    ),
    markdown: posting(
      "Lead Backend Engineer",
      "Reface",
      "Lead the backend of a generative AI app with 250M installs.",
      [
        "Led a backend team of 3+",
        "Python and asyncio",
        "Nice to have: ML model serving",
        "GCP",
      ],
      [...standardOffer, "Contract via your own entity"]
    ),
  },
  {
    id: "djinni:848650",
    title: "Senior Frontend Engineer (React)",
    company: "Readdle",
    url: "https://djinni.co/jobs/848650/",
    datePosted: ago(150),
    lastFetchedAt: ago(14),
    offline: false,
    employmentType: "full_time",
    locationTypes: ["telecommute", "hybrid"],
    candidateCountries: ["EU", "UA"],
    salary: null,
    structured: structured(
      ["5+ years with React"],
      ["TypeScript"],
      ["Design systems", "preferred"],
      ["Performance optimization"]
    ),
    markdown: posting(
      "Senior Frontend Engineer (React)",
      "Readdle",
      "Build Spark for Web, the email client used by millions of professionals.",
      [
        "5+ years with React",
        "TypeScript",
        "Nice to have: design systems",
        "Performance optimization",
      ],
      standardOffer
    ),
  },
  {
    id: "djinni:847990",
    title: "Platform Engineer",
    company: "Kyivstar",
    url: "https://djinni.co/jobs/847990/",
    datePosted: ago(200),
    lastFetchedAt: ago(20),
    offline: false,
    employmentType: "full_time",
    locationTypes: ["hybrid"],
    candidateCountries: ["UA"],
    salary: null,
    structured: null,
    markdown: posting(
      "Platform Engineer",
      "Kyivstar",
      "Help build the internal developer platform for 1,000 engineers.",
      ["Kubernetes", "Terraform", "CI/CD"],
      standardOffer
    ),
  },
]

/** The month matches are as of: the current one, as the backend matches. */
const asOf = DateTime.formatIso(now).slice(0, 7)

/** Triage fields, and the match's criterion assessments: null while matching. */
type EntrySeed = Partial<Triage> & {
  criterionAssessments: Array<CriterionAssessment> | null
}

function entry(
  resumeId: string,
  jobId: string,
  { criterionAssessments, ...triage }: EntrySeed
): JobListEntry {
  const job = sampleJobs.find((item) => item.id === jobId)
  if (!job) throw new Error(`Unknown sample job ${jobId}`)
  return {
    resumeId,
    job,
    match: criterionAssessments
      ? { status: "ready", asOf, criterionAssessments }
      : { status: "processing", asOf: null, criterionAssessments: null },
    triage: {
      seenAt: null,
      stage: null,
      stageChangedAt: triage.stage ? ago(20) : null,
      hiddenAt: null,
      starredAt: null,
      appliedAt: null,
      note: null,
      labelIds: [],
      ...triage,
    },
  }
}

/** Original resumes of the sample resume buckets. */
const [backend, fullstack] = sampleResumeBuckets.map(
  (bucket) => bucket.original.id
)

/** Each resume's job list; jobs without an entry are not in that resume's job list. */
export const sampleJobListEntries: Array<JobListEntry> = [
  entry(backend, "djinni:853571", {
    starredAt: ago(1),
    labelIds: ["label-dream"],
    criterionAssessments: assessments(
      m(
        "met",
        ["L5", "L11", "L16"],
        "About 11 years of backend work since 2015."
      ),
      m(
        "met",
        ["L6", "L17", "L19"],
        "Builds the current pipeline in TypeScript and Bun; earlier Node.js APIs."
      ),
      m(
        "met",
        ["L9"],
        "Owns PostgreSQL schema design and tuning for multi-tenant analytics."
      ),
      m(
        "unknown",
        ["L19"],
        "Kafka is listed as a skill, but no role describes event-driven work with it.",
        "Have you designed or operated Kafka-based services in production?"
      ),
      m("met", ["L2"], "States English C1."),
      m("not_met", [], "No EdTech experience in the resume.")
    ),
  }),
  entry(backend, "djinni:853148", {
    labelIds: ["label-referral"],
    criterionAssessments: assessments(
      m(
        "met",
        ["L5", "L11", "L16"],
        "Engineering roles since 2015, over 10 years."
      ),
      m(
        "unknown",
        ["L7"],
        "Led one team of 5; leadership across several teams is not stated.",
        "Have you set technical direction for more than one team?"
      ),
      m(
        "met",
        ["L6", "L8"],
        "Designed an event pipeline and durable workflows."
      ),
      m(
        "met",
        ["L12"],
        "Four years of Python and Django services at Grammarly."
      ),
      m("met", ["L19"], "Kubernetes listed in skills.")
    ),
  }),
  entry(backend, "djinni:852463", {
    criterionAssessments: assessments(
      m("met", ["L5"], "Well over 2 years of commercial development."),
      m(
        "unknown",
        ["L17"],
        "Node.js is evidenced; React is not mentioned.",
        "Have you built production UIs in React?"
      ),
      m(
        "not_met",
        ["L2"],
        "Lives in Kyiv; the role requires the Chernivtsi office."
      ),
      m("met", ["L2"], "English C1 exceeds B1.")
    ),
  }),
  entry(backend, "djinni:851574", {
    seenAt: ago(20),
    stage: "applied",
    appliedAt: ago(18),
    labelIds: ["label-salary"],
    note: "Applied through the referral from Oleh. Recruiter call expected this week.",
    criterionAssessments: assessments(
      m("met", ["L11", "L12"], "Four years of Python at Grammarly."),
      m("met", ["L12"], "Django services behind the suggestion API."),
      m("met", ["L13"], "Ran services on ECS, SQS and RDS."),
      m(
        "unknown",
        [],
        "No macOS product experience mentioned.",
        "Have you worked on desktop or macOS software?"
      )
    ),
  }),
  entry(backend, "djinni:850912", {
    seenAt: ago(40),
    criterionAssessments: assessments(
      m(
        "unknown",
        ["L7", "L14"],
        "Led a team of 5 since 2022 and mentored juniors; formal management tenure is unclear.",
        "How many years have you managed engineers with direct reports?"
      ),
      m("not_met", [], "No Spark or Airflow experience."),
      m(
        "met",
        ["L7", "L14"],
        "Introduced review standards and mentored engineers."
      ),
      m("not_met", [], "No hardware or IoT background.")
    ),
  }),
  entry(backend, "djinni:850455", {
    seenAt: ago(60),
    stage: "interviewing",
    starredAt: ago(50),
    note: "Tech interview on Thursday 14:00 with the cards team.",
    criterionAssessments: assessments(
      m("not_met", ["L19"], "Go is not among the stated skills."),
      m("met", ["L6", "L11"], "40M transcripts a month and p99 < 80 ms APIs."),
      m("met", ["L9"], "Owns PostgreSQL schema design and tuning.")
    ),
  }),
  entry(backend, "djinni:849877", {
    seenAt: ago(80),
    criterionAssessments: assessments(
      m(
        "met",
        ["L6", "L17"],
        "Node.js since 2015 and TypeScript services today."
      ),
      m(
        "unknown",
        [],
        "Services are described, but not a microservice architecture.",
        "Have you split or operated a microservice system?"
      ),
      m(
        "unknown",
        [],
        "Code review standards stated; testing practice not described.",
        "What testing practices did you introduce?"
      ),
      m("not_met", [], "No GraphQL experience.")
    ),
  }),
  entry(backend, "djinni:849102", {
    seenAt: ago(100),
    hiddenAt: ago(90),
    criterionAssessments: assessments(
      m("met", ["L7"], "Led a team of 5 engineers."),
      m(
        "unknown",
        ["L12"],
        "Python is evidenced; asyncio is not.",
        "Have you built asyncio services?"
      ),
      m("not_met", [], "No ML serving experience."),
      m("not_met", ["L13"], "Cloud experience is AWS, not GCP.")
    ),
  }),
  entry(backend, "djinni:847990", { criterionAssessments: null }),
  entry(fullstack, "djinni:852463", {
    criterionAssessments: assessments(
      m("met", ["L5"], "Commercial development since 2018."),
      m("met", ["L6", "L7"], "React UI and TypeScript APIs at Northwind Labs."),
      m(
        "not_met",
        ["L2"],
        "Lives in Kyiv; the role requires the Chernivtsi office."
      ),
      m("met", ["L2"], "English C1 exceeds B1.")
    ),
  }),
  entry(fullstack, "djinni:848650", {
    starredAt: ago(2),
    labelIds: ["label-relocation"],
    criterionAssessments: assessments(
      m(
        "unknown",
        ["L6", "L10"],
        "React work since about 2018 is implied, not dated.",
        "How many years have you shipped React in production?"
      ),
      m("met", ["L7", "L12"], "TypeScript APIs and a typed client."),
      m(
        "unknown",
        [],
        "No design system work mentioned.",
        "Have you built or maintained a component library?"
      ),
      m(
        "unknown",
        [],
        "Performance work is not described.",
        "Can you describe a frontend performance improvement you led?"
      )
    ),
  }),
  entry(fullstack, "djinni:849877", {
    seenAt: ago(70),
    stage: "rejected",
    criterionAssessments: assessments(
      m(
        "unknown",
        ["L12"],
        "Node.js listed; years not stated.",
        "How many years have you used Node.js?"
      ),
      m("unknown", [], "Not described.", "Have you operated microservices?"),
      m("unknown", [], "Not described.", "How do you test your services?"),
      m("not_met", [], "No GraphQL experience.")
    ),
  }),
]
