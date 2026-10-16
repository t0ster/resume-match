import type { MarkdownWithMeta } from "@/lib/markdown-with-meta";

import { createScrapeSession, type ScrapeSession } from "./lib/common";
import * as djinniModule from "./lib/djinni";
import * as generic from "./lib/generic";
export { createScrapeSession, type ScrapeSession } from "./lib/common";

/** Djinni-specific operations. */
export const djinni = {
  listJobUrls: djinniModule.listJobUrls,
};

/**
 * Fetches a job description web page and converts it to Markdown, dispatching on hostname to a site module.
 * Pass a shared `session` to reuse site setup (tokens, cookies) across calls.
 */
export async function jobDescriptionToMarkdown(
  url: URL,
  session: ScrapeSession = createScrapeSession(),
): Promise<MarkdownWithMeta> {
  switch (url.hostname) {
    case "djinni.co":
      return djinniModule.jobToMarkdown(url, session);
    default:
      return generic.jobToMarkdown(url, session);
  }
}
