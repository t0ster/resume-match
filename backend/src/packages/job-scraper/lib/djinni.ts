import { Effect, Result, Schema } from "effect";
import { FetchHttpClient, HttpClient } from "effect/http";
import { NodeHtmlMarkdown } from "node-html-markdown";
import { type HTMLElement, parse } from "node-html-parser";

import type { MarkdownWithMeta } from "#lib/markdown";

import {
  JobPageNotFound,
  JobPageUnavailable,
  JobPageRequestRejected,
  JobPageUnreadable,
  NotAJobListUrl,
  NotAJobPageUrl,
} from "./errors";

/** Page content that is missing or not recognized; becomes {@link JobPageUnreadable}. */
class UnrecognizedContent extends Error {}

/** schema.org JobPosting `employmentType` values, as published in the page's JSON-LD. */
const employmentTypeSchema = Schema.Literals([
  "FULL_TIME",
  "PART_TIME",
  "CONTRACTOR",
  "TEMPORARY",
  "INTERN",
  "VOLUNTEER",
  "PER_DIEM",
  "OTHER",
]);

/** schema.org `unitText` values for salary periods, as published in the page's JSON-LD. */
const salaryPeriodSchema = Schema.Literals(["HOUR", "DAY", "WEEK", "MONTH", "YEAR"]);

/**
 * Published salary range (`consideredMax`: "Considering up to"), or, when unpublished, Djinni's
 * level relative to other Djinni jobs (1 below average … 4 top range).
 */
type DjinniSalary =
  | {
      min: number;
      max: number;
      consideredMax?: number;
      currency: string;
      period: typeof salaryPeriodSchema.Type;
    }
  | { level: 1 | 2 | 3 | 4; maxLevel: 4 };

/** Work arrangement; same vocabulary as resume `locationTypes`. */
type LocationType = "TELECOMMUTE" | "ONSITE" | "HYBRID";

/** CEFR level, or native speaker; same vocabulary as resume `languages`. */
type LanguageLevel = "A1" | "A2" | "B1" | "B2" | "C1" | "C2" | "NATIVE";

type CompanyType =
  | "PRODUCT"
  | "OUTSOURCE"
  | "OUTSTAFF"
  | "MIXED"
  | "STARTUP"
  | "AGENCY"
  | "IN_HOUSE"
  | "PUBLIC_SECTOR";

/** YAML frontmatter of a Djinni job page. */
export interface DjinniJobMeta {
  /** Stable source listing ID, independent of the URL slug, e.g. "djinni:853571". */
  id: string;
  source: "djinni";
  url: string;
  title: string;
  /** Posting was inactive at fetch time; absent in older crawled documents. */
  offline?: boolean;
  company: string;
  companyProfileUrl?: string;
  companyWebsite?: string;
  salary?: DjinniSalary;
  employmentType?: typeof employmentTypeSchema.Type;
  locationTypes?: LocationType[];
  /** Where candidates are considered: ISO 3166-1 alpha-2 codes, or "EUROPE", "EU", "WORLDWIDE". */
  candidateCountries?: string[];
  /** Office locations: ISO 3166-1 alpha-2 country and cities, e.g. { country: "UA", cities: ["Lviv"] }. */
  offices?: Array<{ country: string; cities: string[] }>;
  /** Required level per ISO 639-1 code, e.g. { en: "B2", uk: "NATIVE" }. */
  languages?: Record<string, LanguageLevel>;
  experienceMonths?: number;
  /** Less experience the employer still considers ("Considering with 3 years"); 0 = no experience. */
  consideredExperienceMonths?: number;
  /** Djinni specializations, e.g. ["Fullstack", "Node.js"]; the first matches `category`. */
  specializations?: string[];
  /** Required experience in months per skill, e.g. { "C#": 60 }. */
  skillExperienceMonths?: Record<string, number>;
  /** Required skills without a stated duration. */
  requiredSkills?: string[];
  /** Required experience in months per domain, e.g. { Fintech: 48 }. */
  domainExperienceMonths?: Record<string, number>;
  companyType?: CompanyType;
  testTask?: true;
  category?: string;
  industry?: string;
  /** UTC; fetch time when an offline page omits its JobPosting JSON-LD. */
  datePosted: string;
  /** When the crawler last fetched the job page, UTC, e.g. "2026-10-16T01:31:32Z". */
  lastFetchedAt: string;
}

/** Fields used from the page's schema.org JobPosting JSON-LD. */
const jobPostingSchema = Schema.Struct({
  /** Kyiv local time without offset, e.g. "2026-10-14T13:42:36.834988". */
  datePosted: Schema.String.check(
    Schema.makeFilter((local) => isKyivDateTime(local), { expected: "a local date-time" }),
  ),
  employmentType: Schema.optionalKey(employmentTypeSchema),
  category: Schema.optionalKey(Schema.String),
  industry: Schema.optionalKey(Schema.String),
  hiringOrganization: Schema.optionalKey(
    Schema.Struct({ sameAs: Schema.optionalKey(Schema.String) }),
  ),
  experienceRequirements: Schema.optionalKey(
    Schema.Struct({ monthsOfExperience: Schema.optionalKey(Schema.Number) }),
  ),
  baseSalary: Schema.optionalKey(
    Schema.Struct({
      currency: Schema.String.check(Schema.isPattern(/^[A-Z]{3}$/)),
      value: Schema.Struct({
        minValue: Schema.Number,
        maxValue: Schema.Number,
        unitText: salaryPeriodSchema,
      }),
    }),
  ),
});

/** Djinni's relative salary badge (tooltip: $ below average … $$$$ top range). */
const salaryLevels: Record<string, 1 | 2 | 3 | 4> = { $: 1, $$: 2, $$$: 3, $$$$: 4 };

const locationTypes: Record<string, LocationType> = {
  "Full Remote": "TELECOMMUTE",
  Remote: "TELECOMMUTE",
  "Hybrid Remote": "HYBRID",
  Office: "ONSITE",
  "Office Work": "ONSITE",
};

const candidateRegions: Record<string, string> = {
  Worldwide: "WORLDWIDE",
  "Countries of Europe": "EUROPE",
  EU: "EU",
};

const companyTypes: Record<string, CompanyType> = {
  Product: "PRODUCT",
  Outsource: "OUTSOURCE",
  Outstaff: "OUTSTAFF",
  Mixed: "MIXED",
  Startup: "STARTUP",
  Agency: "AGENCY",
  "In-house IT in non-IT company": "IN_HOUSE",
  "Government / Public sector": "PUBLIC_SECTOR",
};

/** English name → code, built from `Intl.DisplayNames` over every two-letter code. */
function codesByEnglishName(type: "region" | "language", letters: string): Map<string, string> {
  const names = new Intl.DisplayNames(["en"], { type, fallback: "none" });
  const codes = new Map<string, string>();
  for (const first of letters) {
    for (const second of letters) {
      const code = first + second;
      const name = names.of(code);
      if (name && !codes.has(name)) codes.set(name, code);
    }
  }
  return codes;
}
const countryCodes = codesByEnglishName("region", "ABCDEFGHIJKLMNOPQRSTUVWXYZ");
const languageCodes = codesByEnglishName("language", "abcdefghijklmnopqrstuvwxyz");

function countryCode(name: string): string {
  const code = countryCodes.get(name);
  if (!code) throw new UnrecognizedContent(`Unknown country "${name}"`);
  return code;
}

/** "5 years", "1 year", "0.5 years", "6 months" → months. */
function durationMonths(text: string): number {
  const match = /^(\d+(?:\.\d+)?) (year|month)s?\b/.exec(text);
  if (!match) throw new UnrecognizedContent(`Unknown duration "${text}"`);
  return Math.round(Number(match[1]) * (match[2] === "year" ? 12 : 1));
}

/** "English" and "B2 - Upper Intermediate" or "Native" → ["en", "B2"]. */
function languageRequirement(language: string, level: string): [string, LanguageLevel] {
  const code = languageCodes.get(language);
  if (!code) throw new UnrecognizedContent(`Unknown language "${language}"`);
  const cefr = /^(A1|A2|B1|B2|C1|C2) - /.exec(level)?.[1];
  if (cefr) return [code, cefr as LanguageLevel];
  if (level === "Native") return [code, "NATIVE"];
  throw new UnrecognizedContent(`Unknown language level "${level}"`);
}

/** Fields Djinni shows in the job page sidebar. */
type SidebarFields = Pick<
  DjinniJobMeta,
  | "locationTypes"
  | "candidateCountries"
  | "offices"
  | "consideredExperienceMonths"
  | "specializations"
  | "companyType"
  | "testTask"
> & { consideredMaxSalary?: number };

/**
 * Parses the sidebar list. Every item must be recognized; items that repeat JSON-LD facts
 * (employment type, domain, salary range, experience) or the requirement sections (languages,
 * skill experience) contribute nothing new.
 */
function parseSidebar(items: HTMLElement[]): SidebarFields {
  const fields: SidebarFields = {};
  for (const item of items) {
    const text = textOf(item);
    const locationText = textOf(item.querySelector(".location-text"));
    let match: RegExpExecArray | null;
    if (text.endsWith("Countries where we consider candidates")) {
      fields.candidateCountries = locationText
        .split(/, | or /)
        .map((name) => candidateRegions[name] ?? countryCode(name));
    } else if (text.startsWith("Office: ")) {
      fields.offices = locationText.split(/,\s*(?![^()]*\))/).map((office) => {
        const [, country = "", cities] = /^(.+?)(?: \((.+)\))?$/.exec(office) ?? [];
        return { country: countryCode(country), cities: cities ? cities.split(/,\s*/) : [] };
      });
    } else if (item.querySelector(".fw-medium")) {
      // The skill-experience table here is truncated ("+ 8 more"); its requirement section is complete.
      fields.specializations = textOf(item.querySelector(".fw-medium")).split(", ");
    } else if (item.querySelector("strong.d-block")) {
      fields.locationTypes = text.split(", ").map((name) => {
        const type = locationTypes[name];
        if (!type) throw new UnrecognizedContent(`Unknown work arrangement "${name}"`);
        return type;
      });
    } else if (/years? of experience|^No experience$/.test(text)) {
      const considered = / Considering with (.+?)(?: of experience)?$/.exec(text)?.[1];
      if (considered)
        fields.consideredExperienceMonths =
          considered === "no experience" ? 0 : durationMonths(considered);
    } else if ((match = /^([A-Z][a-z]+) ((?:A1|A2|B1|B2|C1|C2) - .+|Native)$/.exec(text))) {
      languageRequirement(match[1] ?? "", match[2] ?? ""); // validates; values come from the section
    } else if (text.startsWith("$")) {
      const consideredMax = /Considering up to \$(\d+)$/.exec(text)?.[1];
      if (consideredMax) fields.consideredMaxSalary = Number(consideredMax);
    } else if (companyTypes[text]) {
      fields.companyType = companyTypes[text];
    } else if (text === "Test task is needed") {
      fields.testTask = true;
    } else if (!/^(Employment|Domain): /.test(text)) {
      throw new UnrecognizedContent(`Unknown sidebar item "${text}"`);
    }
  }
  return fields;
}

/** Fields Djinni shows in the requirement sections (`h2` headings) below the description. */
type RequirementFields = Pick<
  DjinniJobMeta,
  "languages" | "skillExperienceMonths" | "requiredSkills" | "domainExperienceMonths"
>;

/** Parses the requirement sections. Every non-empty section heading must be recognized. */
function parseRequirementSections(page: HTMLElement): RequirementFields {
  const fields: RequirementFields = {};
  for (const heading of page.querySelectorAll("h2")) {
    const content = heading.nextElementSibling;
    if (!content || !textOf(content)) continue;
    const rows = content
      .querySelectorAll(".detail-rows__line")
      .map((row): [string, string] => [
        textOf(row.querySelector(".detail-rows__name")),
        textOf(row.querySelector(".detail-rows__value")),
      ]);
    const title = textOf(heading);
    switch (title) {
      case "Required languages":
        fields.languages = Object.fromEntries(
          rows.map(([language, level]) => languageRequirement(language, level)),
        );
        break;
      case "Required skills experience":
        fields.skillExperienceMonths = Object.fromEntries(
          rows.map(([skill, duration]) => [skill, durationMonths(duration)]),
        );
        break;
      case "Required domain experience":
        fields.domainExperienceMonths = Object.fromEntries(
          rows.map(([domain, duration]) => [domain, durationMonths(duration)]),
        );
        break;
      case "Required skills":
        fields.requiredSkills = content
          .querySelectorAll("span")
          .flatMap((span) => textOf(span).split(", "))
          .filter(Boolean);
        break;
      default:
        throw new UnrecognizedContent(`Unknown requirement section "${title}"`);
    }
  }
  return fields;
}

/**
 * Collects job page URLs from a Djinni job list (e.g. https://djinni.co/jobs/ or a search
 * such as https://djinni.co/jobs/?primary_keyword=Fullstack), following pagination to the last page.
 */
export const listJobUrls = Effect.fn("JobScraper.djinni.listJobUrls")(function* (
  listUrl: URL,
): Effect.fn.Return<
  URL[],
  NotAJobListUrl | JobPageNotFound | JobPageUnavailable | JobPageRequestRejected | JobPageUnreadable
> {
  if (listUrl.hostname !== "djinni.co" || !listUrl.pathname.startsWith("/jobs/")) {
    return yield* Effect.fail(new NotAJobListUrl({ url: listUrl.href }));
  }

  const jobUrls = new Map<string, URL>();
  const visitedPages = new Set<string>();
  let pageUrl: URL | undefined = listUrl;
  while (pageUrl && !visitedPages.has(pageUrl.href)) {
    visitedPages.add(pageUrl.href);
    const listPageUrl: URL = pageUrl;
    const page: HTMLElement = yield* fetchDjinniPage(listPageUrl);
    const listPage = yield* readPage(listPageUrl, () => readJobList(page, listPageUrl));
    for (const jobUrl of listPage.jobUrls) jobUrls.set(jobUrl.href, jobUrl);
    pageUrl = listPage.nextPageUrl;
  }

  return [...jobUrls.values()];
});

/** Reads a fetched job list page: its job page URLs and the next page's URL, if any. */
function readJobList(page: HTMLElement, pageUrl: URL): { jobUrls: URL[]; nextPageUrl?: URL } {
  const jobUrls = page.querySelectorAll('a[href^="/jobs/"]').flatMap((link) => {
    const href = link.getAttribute("href");
    if (!href || !/^\/jobs\/\d+-/.test(href)) return [];
    const jobUrl = resolveLink(href, pageUrl);
    jobUrl.search = "";
    return [jobUrl];
  });
  const nextLink = page.querySelector('.pagination use[href$="#chevron-right"]')?.closest("a");
  const nextHref = nextLink?.getAttribute("href");
  return {
    jobUrls,
    nextPageUrl: nextHref && nextHref !== "#" ? resolveLink(nextHref, pageUrl) : undefined,
  };
}

/**
 * Runs a reader of a fetched page: {@link UnrecognizedContent} becomes {@link JobPageUnreadable};
 * other exceptions are defects.
 */
function readPage<A>(url: URL, read: () => A): Effect.Effect<A, JobPageUnreadable> {
  return Effect.try({ try: read, catch: (cause) => cause }).pipe(
    Effect.catch((cause) =>
      cause instanceof UnrecognizedContent
        ? Effect.fail(new JobPageUnreadable({ url: url.href, reason: cause.message }))
        : Effect.die(cause),
    ),
  );
}

/** A link on a page, resolved against the page's URL; throws {@link UnrecognizedContent} if malformed. */
function resolveLink(href: string, pageUrl: URL): URL {
  const url = URL.parse(href, pageUrl.href);
  if (!url) throw new UnrecognizedContent(`Malformed link "${href}"`);
  return url;
}

/**
 * The stable job ID a djinni.co job page URL addresses, e.g. "djinni:853571" for
 * https://djinni.co/jobs/853571-some-slug/; independent of the slug, query and fragment.
 */
export const jobPageId = Effect.fn("JobScraper.djinni.jobPageId")(function* (
  url: URL,
): Effect.fn.Return<string, NotAJobPageUrl> {
  const listingId = /^\/jobs\/([1-9]\d*)(?:-[^/]+)?\/?$/.exec(url.pathname)?.[1];
  if (!listingId) return yield* Effect.fail(new NotAJobPageUrl({ url: url.href }));
  return `djinni:${listingId}`;
});

/**
 * Fetches a djinni.co job page and converts it to separate metadata and Markdown title, company
 * and description.
 */
export const jobPageToMarkdown = Effect.fn("jobPageToMarkdown")(function* (
  url: URL,
): Effect.fn.Return<
  MarkdownWithMeta<DjinniJobMeta>,
  NotAJobPageUrl | JobPageNotFound | JobPageUnavailable | JobPageRequestRejected | JobPageUnreadable
> {
  const id = yield* jobPageId(url);
  const page = yield* fetchDjinniPage(url);
  const lastFetchedAt = Temporal.Now.instant().toString({ smallestUnit: "second" });
  return yield* readPage(url, () => readJobPage(page, url, id, lastFetchedAt));
});

/** Reads a fetched job page; throws {@link UnrecognizedContent} for missing or unknown content. */
function readJobPage(
  page: HTMLElement,
  url: URL,
  id: string,
  lastFetchedAt: string,
): MarkdownWithMeta<DjinniJobMeta> {
  const description = page.querySelector(".job-post__description");
  if (!description) throw new UnrecognizedContent("No description");

  const heading = page.querySelector("h1");
  const offlineBadges =
    heading?.querySelectorAll(".badge").filter((badge) => textOf(badge) === "Offline") ?? [];
  const offline =
    offlineBadges.length > 0 ||
    page
      .querySelectorAll('.alert[role="alert"] .fw-medium')
      .some((banner) => textOf(banner) === "The job ad is no longer active");
  for (const badge of offlineBadges) badge.remove();

  const jsonLd = page.querySelector('script[type="application/ld+json"]')?.text;
  const posting = jsonLd
    ? Schema.decodeUnknownResult(jobPostingSchema)(parseJson(jsonLd))
    : undefined;
  const data = posting && Result.isSuccess(posting) ? posting.success : undefined;
  if (!data && (!offline || jsonLd !== undefined)) {
    throw new UnrecognizedContent("No valid JobPosting JSON-LD");
  }

  const title = textOf(heading);
  if (!title) throw new UnrecognizedContent("No title");
  const companyLink = page.querySelector("h1")?.nextElementSibling?.querySelector("a");
  const company = textOf(companyLink);
  if (!company) throw new UnrecognizedContent("No company");
  const salaryBadge = textOf(page.querySelector('span[title^="Salary level"]'));
  const salaryLevel = salaryLevels[salaryBadge];
  if (salaryBadge && !salaryLevel) {
    throw new UnrecognizedContent(`Unknown salary level "${salaryBadge}"`);
  }
  const companyHref = companyLink?.getAttribute("href");
  const sidebar = parseSidebar(page.querySelectorAll("aside .card-body li:not(:has(li))"));
  const requirements = parseRequirementSections(page);
  const { consideredMaxSalary, ...sidebarFields } = sidebar;

  const published = data?.baseSalary;
  const salary: DjinniSalary | undefined = published
    ? {
        min: published.value.minValue,
        max: published.value.maxValue,
        consideredMax: consideredMaxSalary,
        currency: published.currency,
        period: published.value.unitText,
      }
    : salaryLevel
      ? { level: salaryLevel, maxLevel: 4 }
      : undefined;
  const frontmatter: DjinniJobMeta = {
    id,
    source: "djinni",
    url: url.href,
    title,
    offline,
    company,
    companyProfileUrl: companyHref ? resolveLink(companyHref, url).href : undefined,
    companyWebsite: data?.hiringOrganization?.sameAs,
    salary,
    employmentType: data?.employmentType,
    locationTypes: sidebarFields.locationTypes,
    candidateCountries: sidebarFields.candidateCountries,
    offices: sidebarFields.offices,
    languages: requirements.languages,
    experienceMonths: data?.experienceRequirements?.monthsOfExperience,
    consideredExperienceMonths: sidebarFields.consideredExperienceMonths,
    specializations: sidebarFields.specializations,
    skillExperienceMonths: requirements.skillExperienceMonths,
    requiredSkills: requirements.requiredSkills,
    domainExperienceMonths: requirements.domainExperienceMonths,
    companyType: sidebarFields.companyType,
    testTask: sidebarFields.testTask,
    category: data?.category,
    industry: data?.industry,
    datePosted: data ? kyivToUtc(data.datePosted) : lastFetchedAt,
    lastFetchedAt,
  };

  return {
    metadata: frontmatter,
    markdown: [
      `# ${title}`,
      company,
      `## Description\n\n${NodeHtmlMarkdown.translate(description.innerHTML)}`,
    ]
      .filter(Boolean)
      .join("\n\n"),
  };
}

/** Undefined when the text is not JSON. */
function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/** Classifies fetch failures before HTTP details leave the scraper. */
function jobPageFetchFailure(
  url: string,
  status: number | undefined,
  cause?: unknown,
): JobPageUnavailable | JobPageRequestRejected {
  const transient =
    status === undefined ||
    status === 408 ||
    status === 425 ||
    status === 429 ||
    (status >= 500 && status <= 599);
  return transient
    ? new JobPageUnavailable({ url, status, cause })
    : new JobPageRequestRejected({ url, status, cause });
}

/** Fetches and parses a Djinni page. Times out after 30 seconds, aborting the request. */
const fetchDjinniPage = Effect.fn("fetchDjinniPage")(function* (
  url: URL,
): Effect.fn.Return<HTMLElement, JobPageNotFound | JobPageUnavailable | JobPageRequestRejected> {
  const body = yield* Effect.gen(function* () {
    const client = HttpClient.withScope(yield* HttpClient.HttpClient);
    const response = yield* client.get(url);
    const { status } = response;
    if (status === 404 || status === 410) {
      return yield* Effect.fail(new JobPageNotFound({ url: url.href, status }));
    }
    if (status < 200 || status >= 300) {
      return yield* Effect.fail(jobPageFetchFailure(url.href, status));
    }
    return yield* response.text;
  }).pipe(
    Effect.scoped,
    Effect.timeout("30 seconds"),
    Effect.catchTags({
      HttpClientError: (cause) =>
        Effect.fail(jobPageFetchFailure(url.href, cause.response?.status, cause)),
      TimeoutError: (cause) => Effect.fail(new JobPageUnavailable({ url: url.href, cause })),
    }),
    Effect.provide(FetchHttpClient.layer),
  );
  return parse(body);
});

/** Whether the text is a valid local date-time without an offset, as Djinni publishes them. */
function isKyivDateTime(text: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?$/.test(text)) return false;
  try {
    Temporal.PlainDateTime.from(text);
    return true;
  } catch {
    return false;
  }
}

/** Djinni dates are Kyiv local time without an offset; DST-aware conversion to UTC. */
function kyivToUtc(localDateTime: string): string {
  return Temporal.PlainDateTime.from(localDateTime)
    .toZonedDateTime("Europe/Kyiv")
    .toInstant()
    .toString({ smallestUnit: "second" });
}

function textOf(element: HTMLElement | null | undefined): string {
  return element?.text.replace(/\s+/g, " ").trim() ?? "";
}
