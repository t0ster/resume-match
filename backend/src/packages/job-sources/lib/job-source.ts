import type { MarkdownWithMeta } from "#lib/markdown";
import type { jobSchema } from "#packages/structured-job";

/** One job source's conversion; each `lib/<source>.ts` module implements it. */
export interface JobSource {
  /**
   * Converts the source's document (Markdown and the source's own frontmatter) to a job, online
   * and without a structured job. Unvalidated: callers decode the result with `jobSchema`.
   */
  documentToJob(document: MarkdownWithMeta): typeof jobSchema.Encoded;
}
