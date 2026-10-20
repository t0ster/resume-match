import { resolve } from "node:path";

/**
 * Eval data lives in `backend/data/` (gitignored: resumes hold personal data).
 * Node-compatible: promptfoo loads eval files in Node, not Bun.
 */
const evalDataDir = resolve(import.meta.dirname, "../../data");

/** Resume Markdown files; input of the structured-candidate-v0 eval. */
export const resumeMarkdownDir = resolve(evalDataDir, "corpus/resume-markdown");
