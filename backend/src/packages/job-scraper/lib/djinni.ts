import { DateTime, Effect, Result, Schema, type Types } from "effect";
import { NodeHtmlMarkdown } from "node-html-markdown";
import type { HTMLElement } from "node-html-parser";

import type { MarkdownWithMeta } from "#lib/markdown";

import type {
  CompanyType,
  DjinniJobMeta,
  DjinniSalary,
  LanguageLevel,
  LocationType,
} from "../djinni.schema";
import { type IndexPage, NotAJobPageUrl, NotAnIndexUrl } from "../schema";
import { fetchPage, parseJson, readPage, resolveLink, textOf, UnrecognizedContent } from "./page";
import { employmentTypeSchema, salaryPeriodSchema } from "./schema-org";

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

/** Fields Djinni shows in the job page sidebar, filled in while parsing. */
type SidebarFields = Types.Mutable<
  Pick<
    DjinniJobMeta,
    | "locationTypes"
    | "candidateCountries"
    | "offices"
    | "consideredExperienceMonths"
    | "specializations"
    | "companyType"
    | "testTask"
  >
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
        .map((name) =>
          Object.hasOwn(candidateRegions, name) ? candidateRegions[name]! : countryCode(name),
        );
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
        if (!Object.hasOwn(locationTypes, name)) {
          throw new UnrecognizedContent(`Unknown work arrangement "${name}"`);
        }
        return locationTypes[name]!;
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
    } else if (Object.hasOwn(companyTypes, text)) {
      fields.companyType = companyTypes[text]!;
    } else if (text === "Test task is needed") {
      fields.testTask = true;
    } else if (!/^(Employment|Domain): /.test(text)) {
      throw new UnrecognizedContent(`Unknown sidebar item "${text}"`);
    }
  }
  return fields;
}

/** Fields Djinni shows in the requirement sections (`h2` headings) below the description. */
type RequirementFields = Types.Mutable<
  Pick<
    DjinniJobMeta,
    "languages" | "skillExperienceMonths" | "requiredSkills" | "domainExperienceMonths"
  >
>;

/**
 * Parses the requirement sections. Every non-empty section heading must be recognized; headings
 * inside the employer's description are its own content.
 */
function parseRequirementSections(page: HTMLElement): RequirementFields {
  const fields: RequirementFields = {};
  for (const heading of page.querySelectorAll("h2")) {
    if (heading.closest(".job-post__description")) continue;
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

/** A djinni.co job page path, e.g. `/jobs/853571-some-slug/`; its group is the listing ID. */
const jobPagePath = /^\/jobs\/([1-9]\d*)(?:-[^/]+)?\/?$/;

/**
 * The canonical key of a Djinni index page URL (a search: `djinni.co/jobs`, or any path under
 * `/jobs/` that is not a job page, e.g. `/jobs/keyword-fullstack/`, any query): its path with a
 * trailing slash, its query sorted by name, without `page=1` (the first page) or fragment;
 * `/jobs?x` and `/jobs/?x&page=1` share one. Undefined for any other URL.
 */
export function indexKey(url: URL): string | undefined {
  const isIndex =
    url.hostname === "djinni.co" &&
    (url.pathname === "/jobs" || url.pathname.startsWith("/jobs/")) &&
    !jobPagePath.test(url.pathname);
  if (!isIndex) return undefined;
  const key = new URL(url.pathname.endsWith("/") ? url.pathname : `${url.pathname}/`, url.origin);
  const query = new URLSearchParams(url.search);
  if (query.get("page") === "1") query.delete("page");
  query.sort();
  key.search = query.toString();
  return key.href;
}

/**
 * Fetches one Djinni index page (e.g. https://djinni.co/jobs/?primary_keyword=Fullstack or
 * https://djinni.co/jobs/keyword-fullstack/): its job page links and its next page's link, if any.
 */
export const readIndexPage = Effect.fn("readIndexPage")(function* (pageUrl: URL) {
  if (indexKey(pageUrl) === undefined) {
    return yield* Effect.fail(new NotAnIndexUrl({ url: pageUrl.href }));
  }
  const page = yield* fetchPage(pageUrl);
  return yield* readPage(pageUrl, () => readIndex(page, pageUrl));
});

/** Reads a fetched index page: its distinct job page links, then its next page's link, if any. */
function readIndex(page: HTMLElement, pageUrl: URL): IndexPage {
  const list = page.querySelector("ul.list-jobs");
  if (!list) {
    const notice = page
      .querySelectorAll("p.text-secondary")
      .some((p) => textOf(p).startsWith("No jobs found"));
    if (notice) return { links: [] };
    throw new UnrecognizedContent("No job list");
  }
  const links = new Map<string, URL>();
  for (const link of list.querySelectorAll('a[href^="/jobs/"]')) {
    const href = link.getAttribute("href");
    if (!href || !/^\/jobs\/\d+-/.test(href)) continue;
    const jobUrl = resolveLink(href, pageUrl);
    jobUrl.search = "";
    jobUrl.hash = "";
    links.set(jobUrl.href, jobUrl);
  }
  const nextLink = page.querySelector('.pagination use[href$="#chevron-right"]')?.closest("a");
  const nextHref = nextLink?.getAttribute("href");
  if (nextHref && nextHref !== "#") {
    const nextUrl = resolveLink(nextHref, pageUrl);
    links.set(nextUrl.href, nextUrl);
  }
  return { links: [...links.values()] };
}

/**
 * The stable job ID a djinni.co job page URL addresses, e.g. "djinni:853571" for
 * https://djinni.co/jobs/853571-some-slug/; independent of the slug, query and fragment.
 */
export const jobPageId = Effect.fn("jobPageId")(function* (url: URL) {
  const listingId = jobPagePath.exec(url.pathname)?.[1];
  if (!listingId) return yield* Effect.fail(new NotAJobPageUrl({ url: url.href }));
  return `djinni:${listingId}`;
});

/**
 * Fetches a djinni.co job page and converts it to separate metadata and Markdown title, company
 * and description.
 */
export const jobPageToMarkdown = Effect.fn("jobPageToMarkdown")(function* (url: URL) {
  const id = yield* jobPageId(url);
  const page = yield* fetchPage(url);
  const lastFetchedAt = yield* DateTime.now;
  return yield* readPage(url, () => readJobPage(page, url, id, lastFetchedAt));
});

/** Reads a fetched job page; throws {@link UnrecognizedContent} for missing or unknown content. */
function readJobPage(
  page: HTMLElement,
  url: URL,
  id: string,
  lastFetchedAt: DateTime.Utc,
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

  // Script text is raw: entities in it are literal JSON content, never decoded.
  const jsonLd = page.querySelector('script[type="application/ld+json"]')?.rawText;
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
  const salaryLevel = Object.hasOwn(salaryLevels, salaryBadge)
    ? salaryLevels[salaryBadge]
    : undefined;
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
function kyivToUtc(localDateTime: string): DateTime.Utc {
  return DateTime.makeUnsafe(
    Temporal.PlainDateTime.from(localDateTime).toZonedDateTime("Europe/Kyiv").epochMilliseconds,
  );
}
