import type { JobToMarkdown } from "./common";

/** Fallback for sites without their own module. */
export const jobToMarkdown: JobToMarkdown = async (url) => {
  throw new Error(`Not implemented: ${url.href}`);
};
