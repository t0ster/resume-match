import { beforeEach, describe, expect, mock, test } from "bun:test";

import { MockLanguageModelV4 } from "ai/test";

import type { CandidateProfile } from "@/packages/structured-candidate";
import type { StructuredJob } from "@/packages/structured-job";

// Replace the gateway model with a fake one before the package under test loads it.
let model = new MockLanguageModelV4();
mock.module("@/lib/llm", () => ({ modelSettings: () => ({ model }) }));
const { matchCandidateToJob } = await import("@/packages/matching");

/** A model reply whose text is `output` as JSON. */
function reply(output: unknown) {
  return {
    content: [{ type: "text" as const, text: JSON.stringify(output) }],
    finishReason: { unified: "stop" as const, raw: undefined },
    usage: {
      inputTokens: { total: 0, noCache: 0, cacheRead: 0, cacheWrite: 0 },
      outputTokens: { total: 0, text: 0, reasoning: 0 },
    },
    warnings: [],
  };
}

const candidate: CandidateProfile = {
  documentId: "resume.md",
  facts: { country: "UA" },
  experience: [
    {
      id: "role-a",
      employer: "Acme",
      title: "Software Engineer",
      startDate: "2021",
      endDate: "2024",
      datePrecision: "year",
      evidenceIds: ["ev-role"],
    },
  ],
  skills: [{ name: "Python", experienceIds: ["role-a"], evidenceIds: ["ev-python"] }],
  evidence: {
    "ev-role": { quote: "Software Engineer, Acme, 2021–2024" },
    "ev-python": { quote: "Built APIs in Python" },
    "ev-unused": { quote: "Enjoys chess" },
  },
};

const job: StructuredJob = {
  metadata: {},
  criterions: [
    {
      id: "crit-years",
      description: "3+ years of software development",
      importance: "required",
      evidenceIds: ["job-years"],
    },
    {
      id: "crit-russian",
      description: "Fluent Russian",
      importance: "preferred",
      evidenceIds: ["job-russian"],
    },
  ],
  evidence: {
    "job-years": { quote: "3+ years of software development" },
    "job-russian": { quote: "Russian is a plus" },
  },
};

// Prompt refs follow input order: C1 = crit-years, C2 = crit-russian; E1 = ev-role, E2 = ev-python.
const validReply = {
  C1: {
    assessment: "met",
    evidence: ["E1", "E2"],
    reason: "Software Engineer at Acme for 36 months.",
    followUpQuestion: null,
  },
  C2: {
    assessment: "unknown",
    evidence: [],
    reason: "Russian proficiency is not stated.",
    followUpQuestion: "What is your Russian level?",
  },
};

describe("matchCandidateToJob", () => {
  beforeEach(() => {
    model = new MockLanguageModelV4({ doGenerate: reply(validReply) });
  });

  test("asks for one answer per criterion, citing only existing evidence", async () => {
    await matchCandidateToJob(candidate, job);

    const format = model.doGenerateCalls[0]?.responseFormat;
    if (format?.type !== "json") throw new Error("expected a JSON response format");
    const schema = JSON.stringify(format.schema);
    expect(format.schema?.required).toEqual(["C1", "C2"]);
    expect(format.schema?.additionalProperties).toBe(false);
    expect(schema).toContain('"enum":["E1","E2","E3"]');
    expect(schema.match(/"enum":\["E1"/g)).toHaveLength(1);
  });

  test("sends role durations in months", async () => {
    await matchCandidateToJob(candidate, job);

    expect(JSON.stringify(model.doGenerateCalls[0]?.prompt)).toContain('\\"durationMonths\\":36');
  });

  test("maps refs back to IDs and returns a self-contained result", async () => {
    const result = await matchCandidateToJob(candidate, job);

    expect(result).toEqual({
      matches: [
        {
          criterionId: "crit-years",
          assessment: "met",
          candidateEvidenceIds: ["ev-role", "ev-python"],
          reason: "Software Engineer at Acme for 36 months.",
        },
        {
          criterionId: "crit-russian",
          assessment: "unknown",
          candidateEvidenceIds: [],
          reason: "Russian proficiency is not stated.",
          followUpQuestion: "What is your Russian level?",
        },
      ],
      criterions: {
        "crit-years": {
          description: "3+ years of software development",
          importance: "required",
          evidenceIds: ["job-years"],
        },
        "crit-russian": {
          description: "Fluent Russian",
          importance: "preferred",
          evidenceIds: ["job-russian"],
        },
      },
      jobEvidence: job.evidence,
      candidateEvidence: {
        "ev-role": { quote: "Software Engineer, Acme, 2021–2024" },
        "ev-python": { quote: "Built APIs in Python" },
      },
    });
  });

  test.each([
    ["a missing criterion", { C1: validReply.C1 }],
    ["an extra criterion", { ...validReply, C3: validReply.C1 }],
    ["unknown evidence", { ...validReply, C1: { ...validReply.C1, evidence: ["E9"] } }],
    ["an invalid assessment", { ...validReply, C1: { ...validReply.C1, assessment: "maybe" } }],
  ])("rejects a reply with %s", async (_, output) => {
    model = new MockLanguageModelV4({ doGenerate: reply(output) });

    await expect(matchCandidateToJob(candidate, job)).rejects.toThrow();
  });

  test("returns an empty result without calling the model when the job has no criterions", async () => {
    const result = await matchCandidateToJob(candidate, {
      metadata: {},
      criterions: [],
      evidence: {},
    });

    expect(result).toEqual({ matches: [], criterions: {}, jobEvidence: {}, candidateEvidence: {} });
    expect(model.doGenerateCalls).toHaveLength(0);
  });
});
