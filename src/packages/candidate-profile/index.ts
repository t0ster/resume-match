import { generateText } from "ai";
import { modelSettings } from "../../lib/gateway";

export interface CandidateProfile {
  documentId: string;
  experience: Array<{
    id: string;
    employer: string;
    titleRaw: string;
    titleNormalized: string;
    startDate: string; // "YYYY-MM"
    endDate: string;
    datePrecision: "year" | "month";
    evidenceIds: string[];
  }>;
  skills: Array<{
    name: string;
    experienceIds: string[];
    evidenceIds: string[];
  }>;
  evidence: Record<string, { quote: string }>; // key = evidence id
}

export interface ExtractCandidateProfileInput {
  /** Resume as Markdown. */
  resume: string;
  /** Caller-owned id; returned as `sourceDocument.id`. */
  documentId: string;
}

/** Extracts a candidate profile from one resume. Every evidence quote is an exact substring of `resume`. */
export async function extractCandidateProfile(
  input: ExtractCandidateProfileInput,
): Promise<CandidateProfile> {
  const { text } = await generateText({
    abortSignal: AbortSignal.timeout(120_000),
    maxRetries: 0,
    ...modelSettings(),
    prompt: `Reply with the candidate's name from this resume, and nothing else.\n\n${input.resume}`,
  });
  console.log(text);
  throw new Error("Not implemented");
}
