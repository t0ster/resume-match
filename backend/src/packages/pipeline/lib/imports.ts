/**
 * Import page visits' safe failure messages and link identification; `Imports.visitPage` (in
 * `../restate.handlers`) runs the visits.
 */
import { Effect } from "effect";

import type { FindJobError, ReadIndexPageError } from "#packages/postings/restate";
import { Postings } from "#packages/postings/service";

import type { NewImportPage } from "./store";

/** Safe messages for a job page that cannot be imported, by failure tag; error contents are never shown. */
export const jobPageFailureMessages = {
  UnsupportedJobSite: "Unsupported job site",
  NotAJobPageUrl: "Not a job page URL",
  JobPageNotFound: "Job page not found",
  JobPageUnavailable: "Job page could not be fetched",
  JobPageRequestRejected: "Job page request was rejected",
  JobPageUnreadable: "Job page could not be read",
  JobConversionFailed: "Job posting could not be converted",
  ModelUnavailable: "Model service is unavailable",
  ModelRateLimited: "Model service is busy",
  ModelRequestRejected: "Model request was rejected",
  ModelRefused: "Model declined to process this content",
  ModelOutputInvalid: "Model returned an unusable result",
  SalaryEvidenceNotFound: "Extracted salary could not be verified",
} as const satisfies Record<FindJobError["_tag"], string>;

/**
 * Safe messages for an index page that cannot be read, by failure tag. `UnsupportedJobSite` and
 * `NotAnIndexUrl` do not occur: only pages `Postings.identifyPage` calls index pages are read.
 */
export const indexPageFailureMessages = {
  UnsupportedJobSite: "Unsupported job site",
  NotAnIndexUrl: "Not an index page URL",
  JobPageNotFound: "Index page not found",
  JobPageUnavailable: "Index page could not be fetched",
  JobPageRequestRejected: "Index page request was rejected",
  JobPageUnreadable: "Index page could not be read",
} as const satisfies Record<ReadIndexPageError["_tag"], string>;

/** The safe message of a page whose fetch postings failed for good on an internal error. */
export const remoteFailureMessage = "Page could not be imported";

/**
 * The URLs as import pages, one per key, first URL first; `unsupported` lists the URLs that are
 * neither job pages nor index pages of a supported site.
 */
export const identifyPages = Effect.fnUntraced(function* (urls: ReadonlyArray<URL>) {
  const pages = new Map<string, NewImportPage>();
  const unsupported: Array<URL> = [];
  for (const url of urls) {
    const page = yield* Postings.identifyPage(url);
    if (!page) unsupported.push(url);
    else if (!pages.has(page.key)) pages.set(page.key, { ...page, url });
  }
  return { pages: [...pages.values()], unsupported };
});
