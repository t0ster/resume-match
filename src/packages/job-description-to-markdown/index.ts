import { createScrapeSession, type ScrapeSession } from "./lib/common";
import * as djinni from "./lib/djinni";
import * as generic from "./lib/generic";
export { createScrapeSession, type ScrapeSession } from "./lib/common";

/**
 * Fetches a job description web page and converts it to Markdown, dispatching on hostname to a site module.
 * Pass a shared `session` to reuse site setup (tokens, cookies) across calls.
 */
export async function jobDescriptionToMarkdown(
  url: URL,
  session: ScrapeSession = createScrapeSession(),
): Promise<string> {
  switch (url.hostname) {
    case "djinni.co":
      return djinni.jobToMarkdown(url, session);
    default:
      return generic.jobToMarkdown(url, session);
  }
}
