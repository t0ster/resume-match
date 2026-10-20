import type { MarkdownWithMeta } from "@/lib/markdown";

import * as djinniModule from "./lib/djinni";

export type { DjinniJobMeta } from "./lib/djinni";

/** Djinni-specific operations. */
export const djinni = {
  listJobUrls: djinniModule.listJobUrls,
};

/** A crawled job description, discriminated by `source`; metadata is in the source's own shape. */
export type CrawledJob = { source: "djinni" } & MarkdownWithMeta<djinniModule.DjinniJobMeta>;

/** Fetches a job description web page and converts it to Markdown, dispatching on hostname to a site module. */
export async function jobDescriptionToMarkdown(url: URL): Promise<CrawledJob> {
  switch (url.hostname) {
    case "djinni.co":
      return { source: "djinni", ...(await djinniModule.jobToMarkdown(url)) };
    default:
      throw new Error(`Unsupported job site: ${url.href}`);
  }
}
