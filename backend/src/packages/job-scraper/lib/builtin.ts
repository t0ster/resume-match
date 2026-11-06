import { DateTime, Effect, Result, Schema } from "effect";
import type { HttpClient } from "effect/http";
import { NodeHtmlMarkdown } from "node-html-markdown";
import { type HTMLElement, parse } from "node-html-parser";

import type { MarkdownWithMeta } from "#lib/markdown";

import { type BuiltinJobMeta, type BuiltinJobPosting, jobPostingSchema } from "../builtin.schema";
import {
  type JobPageNotFound,
  type JobPageRequestRejected,
  type JobPageUnavailable,
  type JobPageUnreadable,
  NotAJobPageUrl,
  NotASearchUrl,
} from "../schema";
import { fetchPage, parseJson, readPage, textOf, UnrecognizedContent } from "./page";

/** The page's JSON-LD JobPosting node: its description; the rest is metadata. */
const descriptionSchema = Schema.Struct({
  "@type": Schema.Literal("JobPosting"),
  description: Schema.String,
});

/** Built In has no searches. */
export function isSearchUrl(_url: URL): boolean {
  return false;
}

/** Built In searches are not supported. */
export const readSearchPage = Effect.fn("readSearchPage")(function* (
  pageUrl: URL,
): Effect.fn.Return<never, NotASearchUrl, HttpClient.HttpClient> {
  return yield* Effect.fail(new NotASearchUrl({ url: pageUrl.href }));
});

/**
 * The stable job ID a builtin.com job page URL addresses, e.g. "builtin:12005513" for
 * https://builtin.com/job/senior-software-engineer/12005513 or, in the older shape with a category,
 * "builtin:817927" for https://builtin.com/job/hr/recruiting-coordinator-contract/817927;
 * independent of the category, slug, query and fragment.
 */
export const jobPageId = Effect.fn("jobPageId")(function* (
  url: URL,
): Effect.fn.Return<string, NotAJobPageUrl> {
  const listingId = /^\/job\/(?:[^/]+\/)?[^/]+\/([1-9]\d*)\/?$/.exec(url.pathname)?.[1];
  if (!listingId) return yield* Effect.fail(new NotAJobPageUrl({ url: url.href }));
  return `builtin:${listingId}`;
});

/**
 * Fetches a builtin.com job page and converts it to separate metadata and Markdown title, company
 * and description.
 */
export const jobPageToMarkdown = Effect.fn("jobPageToMarkdown")(function* (
  url: URL,
): Effect.fn.Return<
  MarkdownWithMeta<BuiltinJobMeta>,
  | NotAJobPageUrl
  | JobPageNotFound
  | JobPageUnavailable
  | JobPageRequestRejected
  | JobPageUnreadable,
  HttpClient.HttpClient
> {
  const id = yield* jobPageId(url);
  const page = yield* fetchPage(url);
  const lastFetchedAt = yield* DateTime.now;
  return yield* readPage(url, () => readJobPage(page, url, id, lastFetchedAt));
});

/** The JobPosting node of the page's JSON-LD `@graph`s: its description and the rest as published. */
function jobPosting(page: HTMLElement): { description: string; posting: BuiltinJobPosting } {
  // The type attribute is HTML-escaped ("ld&#x2B;json"); the parser decodes it for selectors.
  const nodes = page
    .querySelectorAll('script[type="application/ld+json"]')
    .flatMap((script): unknown[] => {
      // Script text is raw: entities in it are literal JSON content, never decoded.
      const json = parseJson(script.rawText);
      const graph =
        json && typeof json === "object" && "@graph" in json ? json["@graph"] : undefined;
      return Array.isArray(graph) ? graph : [json];
    });
  for (const node of nodes) {
    const described = Schema.decodeUnknownResult(descriptionSchema)(node);
    if (Result.isFailure(described)) continue;
    const { description: _description, ...rest } = node as Record<string, unknown>;
    const posting = Schema.decodeUnknownResult(jobPostingSchema)(rest);
    if (Result.isFailure(posting)) {
      throw new UnrecognizedContent(`Invalid JobPosting JSON-LD: ${posting.failure.message}`);
    }
    return { description: described.success.description, posting: posting.success };
  }
  throw new UnrecognizedContent("No valid JobPosting JSON-LD");
}

/** Reads a fetched job page; throws {@link UnrecognizedContent} for missing or unknown content. */
function readJobPage(
  page: HTMLElement,
  url: URL,
  id: string,
  lastFetchedAt: DateTime.Utc,
): MarkdownWithMeta<BuiltinJobMeta> {
  const { description, posting } = jobPosting(page);
  // The posting header card; recommendation cards further down repeat the same icons.
  const header = page.querySelector(".col-12.col-lg-3");
  const headerText = (icon: string) =>
    textOf(header?.querySelector(`i.${icon}`)?.parentNode?.parentNode) || undefined;
  const arrangement = headerText("fa-house-building");
  const offline = page.querySelector('i[title="Sorry, this job was removed"]') !== null;

  const frontmatter: BuiltinJobMeta = {
    id,
    source: "builtin",
    url: url.href,
    title: posting.title,
    offline,
    company: posting.hiringOrganization.name,
    companyProfileUrl: posting.hiringOrganization.sameAs,
    lastFetchedAt,
    jobPosting: posting,
    header: {
      arrangement,
      salary: headerText("fa-sack-dollar"),
      seniority: headerText("fa-trophy"),
      locations: headerLocations(header),
      badges: nonEmpty(
        header?.querySelectorAll(".bg-pretty-blue-highlight").map((badge) => textOf(badge)) ?? [],
      ),
    },
    builtinSummary: builtinSummary(page),
    builtinSkills: nonEmpty(
      page
        .querySelectorAll("h2")
        .find((heading) => textOf(heading) === "Skills Required")
        ?.nextElementSibling?.querySelectorAll("li")
        .map((item) => textOf(item)) ?? [],
    ),
  };

  return {
    metadata: frontmatter,
    markdown: builtinMarkdown(frontmatter, NodeHtmlMarkdown.translate(description)),
  };
}

/** A posting's Markdown from its metadata and its description as Markdown. */
export function builtinMarkdown(meta: BuiltinJobMeta, description: string): string {
  return [
    `# ${meta.title}`,
    meta.company,
    meta.header.seniority && `Seniority: ${meta.header.seniority}`,
    `## Description\n\n${description}`,
  ]
    .filter(Boolean)
    .join("\n\n");
}

/** The header's locations: the "N Locations" tooltip entries, or the single location text. */
function headerLocations(header: HTMLElement | null): string[] | undefined {
  const location = header?.querySelector("i.fa-location-dot")?.parentNode?.parentNode;
  const tooltip = location?.querySelector("[data-bs-toggle=tooltip]")?.getAttribute("title");
  if (tooltip)
    return nonEmpty(
      parse(tooltip)
        .querySelectorAll("div > div")
        .map((entry) => textOf(entry)),
    );
  const text = textOf(location);
  return text ? [text] : undefined;
}

/** Built In's generated summary: the text just above its "Summary Generated by Built In" divider. */
function builtinSummary(page: HTMLElement): string | undefined {
  const label = page
    .querySelectorAll(".fs-xs")
    .find((element) => textOf(element) === "Summary Generated by Built In");
  return textOf(label?.parentNode?.parentNode?.previousElementSibling) || undefined;
}

function nonEmpty(texts: string[]): string[] | undefined {
  const present = texts.filter(Boolean);
  return present.length > 0 ? present : undefined;
}
