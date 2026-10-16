import { readFile } from "node:fs/promises";
import { isAbsolute } from "node:path";

import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

const evidenceSchema = z.record(z.string(), z.object({ quote: z.string() }));

/** Shape written by `bun src/cli.ts match-raw ...` (MatchResult in the matching package). */
const matchResultSchema = z.object({
  jobMetadata: z
    .object({
      id: z.string().min(1).regex(/\S/),
      url: z.url({ protocol: /^https?$/ }).optional(),
      title: z.string().trim().optional(),
    })
    .catchall(z.json()),
  candidateMetadata: z.record(z.string(), z.json()),
  matches: z.array(
    z.object({
      criterionId: z.string(),
      assessment: z.enum(["met", "not_met", "unknown"]),
      candidateEvidenceIds: z.array(z.string()),
      reason: z.string(),
      followUpQuestion: z.string().optional(),
    }),
  ),
  criterions: z.record(
    z.string(),
    z.object({
      description: z.string(),
      importance: z.enum(["required", "preferred"]),
      evidenceIds: z.array(z.string()),
    }),
  ),
  jobEvidence: evidenceSchema,
  candidateEvidence: evidenceSchema,
});

export type MatchResult = z.infer<typeof matchResultSchema>;
export type Assessment = MatchResult["matches"][number]["assessment"];

export type LoadMatchResult = { ok: true; data: MatchResult } | { ok: false; error: string };

/** Reads and validates a match result JSON file from the local file system. */
export const loadMatchResult = createServerFn({ method: "GET" })
  .validator((path: string) => path)
  .handler(async ({ data: path }): Promise<LoadMatchResult> => {
    if (!isAbsolute(path) || !path.endsWith(".json")) {
      return { ok: false, error: "Path must be an absolute path to a .json file." };
    }
    let text: string;
    try {
      text = await readFile(path, "utf8");
    } catch (error) {
      return { ok: false, error: `Cannot read file: ${(error as Error).message}` };
    }
    let json: unknown;
    try {
      json = JSON.parse(text);
    } catch {
      return { ok: false, error: "File is not valid JSON." };
    }
    const parsed = matchResultSchema.safeParse(json);
    if (!parsed.success) {
      return { ok: false, error: `Not a match result file: ${z.prettifyError(parsed.error)}` };
    }
    const missing = parsed.data.matches.find(
      ({ criterionId }) => !parsed.data.criterions[criterionId],
    );
    if (missing) {
      return { ok: false, error: `Match references unknown criterion: ${missing.criterionId}` };
    }
    return { ok: true, data: parsed.data };
  });
