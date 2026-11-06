import { DateTime, Effect, Result, Schema } from "effect";
import type { HttpClient } from "effect/http";
import { NodeHtmlMarkdown } from "node-html-markdown";
import type { HTMLElement } from "node-html-parser";

import type { MarkdownWithMeta } from "#lib/markdown";

import { type IndeedJobMeta, indeedJobTypeSchema, indeedRemoteWorkSchema } from "../indeed.schema";
import {
  type JobPageNotFound,
  type JobPageRequestRejected,
  type JobPageUnavailable,
  type JobPageUnreadable,
  NotAJobPageUrl,
  NotASearchUrl,
} from "../schema";
import { fetchPage, parseJson, readPage, UnrecognizedContent } from "./page";

const absent = <S extends Schema.Top>(schema: S) => Schema.optional(Schema.NullOr(schema));

/** The page's `window._rootProps`: the fields read from its `preloadedVJData`. */
const rootPropsSchema = Schema.Struct({
  preloadedVJData: Schema.Struct({
    jobTitle: Schema.NonEmptyString,
    jobCountry: absent(Schema.String),
    salaryInfoModel: absent(Schema.Record(Schema.String, Schema.Json)),
    hiringInsightsModel: absent(Schema.Struct({ age: absent(Schema.String) })),
    jobInfoWrapperModel: Schema.Struct({
      jobInfoModel: Schema.Struct({
        sanitizedJobDescription: Schema.String,
        showExpiredHeader: Schema.Boolean,
        jobInfoHeaderModel: Schema.Struct({
          companyName: Schema.NonEmptyString,
          formattedLocation: absent(Schema.String),
          remoteWorkModel: absent(indeedRemoteWorkSchema),
        }),
        jobDescriptionSectionModel: absent(
          Schema.Struct({
            jobDetailsSection: absent(
              Schema.Struct({
                isJobExpired: absent(Schema.Boolean),
                jobTypes: absent(Schema.Array(indeedJobTypeSchema)),
              }),
            ),
          }),
        ),
      }),
    }),
  }),
});

/** Indeed searches are not supported. */
export function isSearchUrl(_url: URL): boolean {
  return false;
}

/** Indeed searches are not supported. */
export const readSearchPage = Effect.fn("readSearchPage")(function* (
  pageUrl: URL,
): Effect.fn.Return<never, NotASearchUrl, HttpClient.HttpClient> {
  return yield* Effect.fail(new NotASearchUrl({ url: pageUrl.href }));
});

/** The job key of an `https://{www,<cc>}.indeed.com/viewjob?jk=<jk>` URL. */
function jobKey(url: URL): string | undefined {
  const keys = url.searchParams.getAll("jk");
  return url.protocol === "https:" && url.pathname === "/viewjob" && keys.length === 1 && keys[0]
    ? keys[0]
    : undefined;
}

/** The www URL every Indeed host's job page has; country hosts 404 foreign jobs. */
function canonicalUrl(jk: string): URL {
  const url = new URL("https://www.indeed.com/viewjob");
  url.searchParams.set("jk", jk);
  return url;
}

/**
 * The stable job ID an Indeed job page URL addresses, e.g. "indeed:4258f583ef6a4733" for
 * https://es.indeed.com/viewjob?jk=4258f583ef6a4733; independent of the host and other query fields.
 */
export const jobPageId = Effect.fn("jobPageId")(function* (
  url: URL,
): Effect.fn.Return<string, NotAJobPageUrl> {
  const jk = jobKey(url);
  if (!jk) return yield* Effect.fail(new NotAJobPageUrl({ url: url.href }));
  return `indeed:${jk}`;
});

/**
 * Fetches an Indeed job page from its canonical www URL and converts it to separate metadata and
 * Markdown title, company, location and description. A Cloudflare challenge is retried once.
 */
export const jobPageToMarkdown = Effect.fn("jobPageToMarkdown")(function* (
  url: URL,
): Effect.fn.Return<
  MarkdownWithMeta<IndeedJobMeta>,
  | NotAJobPageUrl
  | JobPageNotFound
  | JobPageUnavailable
  | JobPageRequestRejected
  | JobPageUnreadable,
  HttpClient.HttpClient
> {
  const id = yield* jobPageId(url);
  const canonical = canonicalUrl(id.slice("indeed:".length));
  const page = yield* fetchPage(canonical, { challengeRetryDelay: "15 seconds" });
  const lastFetchedAt = yield* DateTime.now;
  return yield* readPage(canonical, () => readJobPage(page, canonical, id, lastFetchedAt));
});

/** The decoded `window._rootProps = {…};` line; JSON only, never executed. */
function rootProps(page: HTMLElement): typeof rootPropsSchema.Type {
  for (const script of page.querySelectorAll("script")) {
    const line = /^\s*window\._rootProps = (.*);\s*$/m.exec(script.rawText)?.[1];
    if (line === undefined) continue;
    const props = Schema.decodeUnknownResult(rootPropsSchema)(parseJson(line));
    if (Result.isFailure(props)) {
      throw new UnrecognizedContent(`Invalid _rootProps: ${props.failure.message}`);
    }
    return props.success;
  }
  throw new UnrecognizedContent("No _rootProps");
}

/** Reads a fetched job page; throws {@link UnrecognizedContent} for missing or unknown content. */
function readJobPage(
  page: HTMLElement,
  url: URL,
  id: string,
  lastFetchedAt: DateTime.Utc,
): MarkdownWithMeta<IndeedJobMeta> {
  const data = rootProps(page).preloadedVJData;
  const job = data.jobInfoWrapperModel.jobInfoModel;
  const header = job.jobInfoHeaderModel;
  const details = job.jobDescriptionSectionModel?.jobDetailsSection;
  const isJobExpired = details?.isJobExpired ?? undefined;

  const metadata: IndeedJobMeta = {
    id,
    source: "indeed",
    url: url.href,
    title: data.jobTitle,
    offline: isJobExpired === true || job.showExpiredHeader,
    company: header.companyName,
    lastFetchedAt,
    jobCountry: data.jobCountry ?? undefined,
    formattedLocation: header.formattedLocation ?? undefined,
    remoteWorkModel: header.remoteWorkModel ?? undefined,
    jobTypes: details?.jobTypes ?? [],
    salaryInfoModel: data.salaryInfoModel ?? undefined,
    age: data.hiringInsightsModel?.age ?? undefined,
    isJobExpired,
    showExpiredHeader: job.showExpiredHeader,
  };

  return {
    metadata,
    markdown: indeedMarkdown(metadata, NodeHtmlMarkdown.translate(job.sanitizedJobDescription)),
  };
}

/** A posting's Markdown from its metadata and its description as Markdown. */
function indeedMarkdown(meta: IndeedJobMeta, description: string): string {
  const location = [meta.formattedLocation, meta.remoteWorkModel?.text].filter(Boolean).join(" · ");
  return [
    `# ${meta.title}`,
    meta.company,
    location && `Location: ${location}`,
    `## Description\n\n${description}`,
  ]
    .filter(Boolean)
    .join("\n\n");
}
