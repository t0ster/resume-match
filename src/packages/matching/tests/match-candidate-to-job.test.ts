import { beforeEach, describe, expect, mock, test } from "bun:test";

import { MockLanguageModelV4 } from "ai/test";

import type { CandidateResume } from "@/packages/candidate-resume";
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

const candidate: CandidateResume = {
  metadata: { country: "UA", languages: [{ language: "English", level: "B2" }] },
  lines: [
    { id: "L1", text: "Software Engineer, Acme, 2021–2024" },
    { id: "L2", text: "Built APIs in Python" },
    { id: "L3", text: "Enjoys chess" },
  ],
  timeline: {
    totalMonths: 48,
    roles: [
      {
        titleLineId: "L1",
        dateLineId: "L1",
        startDate: "2021-01",
        endDate: "2024-12",
        datePrecision: "year",
        months: 48,
      },
    ],
  },
};

const job: StructuredJob = {
  metadata: { id: "djinni:853571", title: "Software Engineer", remote: true },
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

// Job refs follow input order: C1 = crit-years, C2 = crit-russian; line ids are unchanged.
const validReply = {
  C1: {
    assessment: "met",
    evidence: ["L1", "L2"],
    reason: "Software Engineer at Acme for approximately 48 months.",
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
    expect(schema).toContain('"enum":["L1","L2","L3"]');
    expect(schema.match(/"enum":\["L1"/g)).toHaveLength(1);
  });

  test("sends the full resume and precomputed timeline, but not candidate or job metadata", async () => {
    await matchCandidateToJob(candidate, job);

    const prompt = model.doGenerateCalls[0]?.prompt;
    const message = prompt?.find((message) => message.role === "user");
    if (!message || typeof message.content === "string") throw new Error("expected user parts");
    const part = message.content.find((part) => part.type === "text");
    if (part?.type !== "text") throw new Error("expected text part");
    const [criteriaSection, timelineSection, resumeSection] = part.text.split("\n\n");
    expect(criteriaSection).toStartWith("## Job criteria\n");
    expect(JSON.parse(timelineSection?.replace("## Candidate timeline\n", "") ?? "")).toEqual(
      candidate.timeline,
    );
    expect(resumeSection).toBe(
      "## Resume\n[L1] Software Engineer, Acme, 2021–2024\n[L2] Built APIs in Python\n[L3] Enjoys chess",
    );
    expect(part.text).not.toContain('"facts"');
    expect(part.text).not.toContain('"metadata"');
    expect(part.text).not.toContain('"country"');
    expect(part.text).not.toContain('"remote"');
    expect(part.text).not.toContain('"asOf"');
  });

  test("maps refs back to IDs and returns a self-contained result", async () => {
    const result = await matchCandidateToJob(candidate, job);

    expect(result).toEqual({
      jobMetadata: job.metadata,
      candidateMetadata: candidate.metadata,
      matches: [
        {
          criterionId: "crit-years",
          assessment: "met",
          candidateEvidenceIds: ["L1", "L2"],
          reason: "Software Engineer at Acme for approximately 48 months.",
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
        L1: { quote: "Software Engineer, Acme, 2021–2024" },
        L2: { quote: "Built APIs in Python" },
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
      metadata: job.metadata,
      criterions: [],
      evidence: {},
    });

    expect(result).toEqual({
      jobMetadata: job.metadata,
      candidateMetadata: candidate.metadata,
      matches: [],
      criterions: {},
      jobEvidence: {},
      candidateEvidence: {},
    });
    expect(model.doGenerateCalls).toHaveLength(0);
  });
});
