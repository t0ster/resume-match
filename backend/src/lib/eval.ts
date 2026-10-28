/**
 * Eval helpers: data paths and provider error text. Node-compatible: promptfoo loads eval files in
 * Node, not Bun.
 */
import { resolve } from "node:path";

/** Eval data lives in `backend/data/` (gitignored: resumes hold personal data). */
const evalDataDir = resolve(import.meta.dirname, "../../data");

/** Resume Markdown files; input of the structured-resume-v0 eval. */
export const resumeMarkdownDir = resolve(evalDataDir, "corpus/resume-markdown");

/**
 * Provider error text: tagged errors include their tag, operation, HTTP status and message;
 * other errors use their message.
 */
export function evalErrorMessage(error: unknown): string {
  if (!(error instanceof Error)) return String(error);
  const { _tag, operation, statusCode } = error as Error & {
    _tag?: unknown;
    operation?: unknown;
    statusCode?: unknown;
  };
  if (typeof _tag !== "string") return error.message;
  const during = typeof operation === "string" ? ` during ${operation}` : "";
  const status = typeof statusCode === "number" ? ` (HTTP ${statusCode})` : "";
  return `${_tag}${during}${status}: ${error.message}`;
}
