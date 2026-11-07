/**
 * The resume template, ported from the homepage's v2 résumé document. Its Tailwind classes are the
 * trusted source of the page's CSS (see `./render`): keep every class name a literal here.
 */
import type { ReactNode } from "react";
import { type Components, Streamdown } from "streamdown";

import type { FilledTemplate } from "../schema";

type TemplateJob = FilledTemplate["employment"][number];

/** Summary Markdown: text, inline formatting and links only; images become their alt text. */
const summaryElements = ["p", "a", "strong", "em", "del", "code", "br", "img"];

const summaryMarkdownComponents: Components = {
  p: ({ children }) => <p>{children}</p>,
  a: ({ children, href }) => <a href={href}>{children}</a>,
  img: ({ alt }) => <>{alt}</>,
};

const sectionHeading = "text-xl font-bold mb-2 pb-1 border-b border-gray-800 resume-keep-heading";

/** The GitHub link target: a web URL, or a scheme-less address made one; other schemes are never linked. */
const githubHref = (github: string) =>
  /^https?:\/\//i.test(github) ? github : github.includes(":") ? undefined : `https://${github}`;

/**
 * A string as a quoted CSS string, safe inside `<style>`: string terminators (`\`, `"`, newlines,
 * form feed), markup characters and every other non-printable character become `\HH ` escapes.
 */
const cssString = (value: string) =>
  `"${value.replace(
    // oxlint-disable-next-line no-control-regex -- control characters are exactly what must be escaped
    /[\\"<>&\u0000-\u001f\u007f-\u009f\u2028\u2029]/g,
    (char) => `\\${char.charCodeAt(0).toString(16)} `,
  )}"`;

function TechnologiesLine({ technologies }: { readonly technologies: string }) {
  return (
    <p className="text-sm text-gray-700 mt-2 resume-keep-technologies">
      <strong className="text-black">Technologies:</strong> {technologies}
    </p>
  );
}

function DetailedJob({ job }: { readonly job: TemplateJob }) {
  return (
    <article className="mb-3">
      <div className="mb-1 resume-keep-together resume-keep-heading">
        <div className="flex flex-wrap justify-between items-baseline gap-x-3">
          <h3 className="text-lg font-semibold">{job.company}</h3>
          <span className="text-sm italic text-gray-700 whitespace-nowrap">{job.period}</span>
        </div>
        <div className="text-base font-medium text-gray-700">{job.title}</div>
      </div>
      <JobDescription description={job.description} />
      {job.technologies && <TechnologiesLine technologies={job.technologies.join(", ")} />}
    </article>
  );
}

function CompactJob({ job }: { readonly job: TemplateJob }) {
  return (
    <article className="mb-2 resume-keep-together">
      <h3 className="text-base">
        <span className="font-semibold">{job.company}</span>
        <span className="text-gray-700"> — {job.title}</span>
        <span className="text-sm italic text-gray-700 whitespace-nowrap"> | {job.period}</span>
      </h3>
      <JobDescription description={job.description} />
    </article>
  );
}

function JobDescription({ description }: { readonly description: ReadonlyArray<string> }) {
  if (description.length === 0) return null;
  return (
    <ul className="mt-1 pl-5 list-disc">
      {description.map((item, index) => (
        <li key={index} className="mb-1 resume-keep-together">
          {item}
        </li>
      ))}
    </ul>
  );
}

function Section({
  children,
  className,
}: {
  readonly children: ReactNode;
  readonly className?: string;
}) {
  return <section className={className ?? "mb-5"}>{children}</section>;
}

/** The resume template filled with a version's content. */
export function ResumeDocument({ data }: { readonly data: FilledTemplate }) {
  const earlierTechnologies = [
    ...new Set(data.earlierEmployment.flatMap((job) => job.technologies ?? [])),
  ].join(", ");

  return (
    <>
      <style>{`
        @page {
          size: A4;
          margin: 1cm 2cm 2cm 2cm;

          @bottom-right {
            content: ${cssString(`${data.name} | `)} counter(page) " / " counter(pages);
            font-size: 10px;
            color: var(--color-gray-700);
          }
        }

        @media print {
          html,
          body {
            background: white !important;
            color-scheme: light !important;
          }

          .resume-keep-together {
            break-inside: avoid;
          }

          .resume-keep-heading {
            break-after: avoid;
          }

          .resume-keep-technologies {
            break-before: avoid;
            break-inside: avoid;
          }
        }

        @media screen {
          body {
            background: #f5f5f5;
          }

          .resume-container {
            padding: 1cm 2cm;
          }
        }

        @media screen and (max-width: 640px) {
          .resume-container {
            padding: 1.5rem 1.25rem;
          }
        }
      `}</style>

      <main className="resume-container max-w-[210mm] mx-auto bg-white text-black font-sans text-base leading-[1.4]">
        <header className="mb-5 text-center">
          <h1 className="text-4xl font-bold mb-2 tracking-wider">{data.name.toUpperCase()}</h1>
          <div className="text-base font-medium mb-2">{data.title}</div>
          <div className="flex flex-wrap gap-2 justify-center items-center text-[0.95rem]">
            <a href={`mailto:${data.contact.email}`} className="text-black no-underline">
              {data.contact.email}
            </a>
            {data.contact.phone && (
              <>
                <span aria-hidden="true">•</span>
                <span>{data.contact.phone}</span>
              </>
            )}
            <span aria-hidden="true">•</span>
            {githubHref(data.contact.github) ? (
              <a href={githubHref(data.contact.github)} className="text-black no-underline">
                {data.contact.github.replace(/^https:\/\//, "")}
              </a>
            ) : (
              <span>{data.contact.github}</span>
            )}
          </div>
        </header>

        <Streamdown
          mode="static"
          className="mb-5"
          linkSafety={{ enabled: false }}
          skipHtml
          remarkRehypeOptions={{ allowDangerousHtml: false }}
          allowedElements={summaryElements}
          unwrapDisallowed
          components={summaryMarkdownComponents}
        >
          {data.summary}
        </Streamdown>

        <Section>
          <h2 className={sectionHeading}>Technical Skills</h2>
          {data.skills.map(({ category, skills }, index) => (
            <p key={index} className="text-sm mt-1">
              <strong>{category}:</strong> {skills}
            </p>
          ))}
        </Section>

        <Section>
          <h2 className={sectionHeading}>Experience</h2>
          {data.employment.map((job, index) => (
            <DetailedJob key={index} job={job} />
          ))}
        </Section>

        {data.earlierEmployment.length > 0 && (
          <Section>
            <h2 className={sectionHeading}>Earlier Experience</h2>
            {data.earlierEmployment.map((job, index) => (
              <CompactJob key={index} job={job} />
            ))}
            {earlierTechnologies && <TechnologiesLine technologies={earlierTechnologies} />}
          </Section>
        )}

        <Section
          className={data.languages?.length ? "mb-5 resume-keep-together" : "resume-keep-together"}
        >
          <h2 className={sectionHeading}>Education</h2>
          <div className="flex flex-wrap justify-between items-baseline gap-x-2">
            <h3 className="text-lg font-semibold">{data.education.degree}</h3>
            <span className="text-sm italic text-gray-700">{data.education.period}</span>
          </div>
          <p className="text-gray-700">{data.education.institution}</p>
        </Section>

        {data.languages && data.languages.length > 0 && (
          <Section className="resume-keep-together">
            <h2 className={sectionHeading}>Languages</h2>
            {data.languages.map((language, index) => (
              <p key={index} className="text-sm mt-1">
                {language}
              </p>
            ))}
          </Section>
        )}
      </main>
    </>
  );
}
