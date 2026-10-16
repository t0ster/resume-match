import { readFile, readdir, stat } from "node:fs/promises";
import { isAbsolute, join } from "node:path";

import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

const evidenceSchema = z.record(z.string(), z.object({ quote: z.string() }));

/** Shape written by `bun src/cli match-raw ...` (MatchResult in the matching package). */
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

/** Position of the shown job in a `bun src/cli match` output folder. */
export interface FolderPosition {
  /** Job folder name, e.g. "0005-creatio-developer-angular-net". */
  job: string;
  /** 0-based index among job folders that contain a match.json. */
  index: number;
  total: number;
  previous?: string;
  next?: string;
}

export type LoadMatchResult =
  | { ok: true; data: MatchResult; folder?: FolderPosition }
  | { ok: false; error: string; folder?: FolderPosition };

/**
 * Reads and validates a match result from the local file system. `path` is either a match JSON
 * file or a `bun src/cli match` output folder; for a folder, `job` picks the job subfolder
 * (default: the first) and the result carries the previous and next jobs.
 */
export const loadMatchResult = createServerFn({ method: "GET" })
  .validator(z.object({ path: z.string(), job: z.string().optional() }))
  .handler(async ({ data: { path, job } }): Promise<LoadMatchResult> => {
    if (!isAbsolute(path)) return { ok: false, error: "Path must be absolute." };
    const isFolder = await stat(path).then(
      (stats) => stats.isDirectory(),
      () => false,
    );
    if (!isFolder) return readMatchResult(path);

    const entries = await readdir(path, { withFileTypes: true });
    const jobs: string[] = [];
    for (const entry of entries.filter((entry) => entry.isDirectory())) {
      if (await stat(join(path, entry.name, "match.json")).catch(() => undefined)) {
        jobs.push(entry.name);
      }
    }
    jobs.sort();
    if (!jobs.length) return { ok: false, error: "Folder has no job subfolders with match.json." };
    const index = job === undefined ? 0 : jobs.indexOf(job);
    if (index === -1) return { ok: false, error: `Folder has no job "${job}" with match.json.` };
    const folder: FolderPosition = {
      job: jobs[index]!,
      index,
      total: jobs.length,
      previous: jobs[index - 1],
      next: jobs[index + 1],
    };
    return { ...(await readMatchResult(join(path, folder.job, "match.json"))), folder };
  });

async function readMatchResult(path: string): Promise<LoadMatchResult> {
  if (!path.endsWith(".json")) {
    return { ok: false, error: "Path must be a .json file or a match output folder." };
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
}
