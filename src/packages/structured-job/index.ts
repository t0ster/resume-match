/** Requirements of one job, each independently assessable against a candidate. */
export interface JobCriteria {
  criteria: Array<{
    id: string;
    /** One specific requirement, e.g. "4+ years of full-stack development". */
    description: string;
    importance: "required" | "preferred";
    evidenceIds: string[];
  }>;
  evidence: Record<string, { quote: string }>; // key = evidence id
}

/** Extracts job criteria from a job description. Every evidence quote is an exact substring of `jobMarkdown`. */
export async function extractJobCriteria(jobMarkdown: string): Promise<JobCriteria> {
  throw new Error(`Not implemented: ${jobMarkdown.length} characters`);
}
