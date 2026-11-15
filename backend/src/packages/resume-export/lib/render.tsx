export * as ResumeRenderer from "./render";

import { readdir, readFile } from "node:fs/promises";

import { compile } from "@tailwindcss/node";
import { Scanner } from "@tailwindcss/oxide";
import { Context, Effect, FileSystem, Layer, Stream } from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";
import { renderToStaticMarkup } from "react-dom/server";

import { settings } from "#lib/config";

import type { FilledTemplate, ResumeTemplateId } from "../schema";
import { resumeTemplates } from "./templates";

export interface Interface {
  /** The filled template in the given template as one self-contained HTML page: inline CSS, no scripts. */
  readonly html: (data: FilledTemplate, template: ResumeTemplateId) => Effect.Effect<string>;
  /** The filled template in the given template printed to an A4 PDF by headless Chrome. */
  readonly pdf: (data: FilledTemplate, template: ResumeTemplateId) => Effect.Effect<Uint8Array>;
}

/** Renders filled templates. Chrome failures and timeouts are defects. */
export class Service extends Context.Service<Service, Interface>()(
  "resume-match/resume-export/ResumeRenderer",
) {}

/** Exercises every element and class the template and the summary Markdown can produce. */
const sampleTemplate: FilledTemplate = {
  name: "Sample Name",
  title: "Title",
  contact: { email: "a@example.com", phone: "+1", github: "https://github.com/sample" },
  summary: "Text **strong** *em* ~~del~~ `code` [link](https://example.com)",
  technologies: [{ category: "Category", items: "Items" }],
  employment: [
    {
      company: "C",
      title: "T",
      period: "P",
      roleSummary: "S",
      bullets: ["D"],
      technologies: ["Tech"],
    },
  ],
  earlierEmployment: [
    {
      company: "C",
      title: "T",
      period: "P",
      roleSummary: "S",
      bullets: ["D"],
      technologies: ["Tech"],
    },
  ],
  education: { degree: "D", institution: "I", period: "P" },
  languages: ["English"],
};

/**
 * The page's CSS, the same for every template and document, built once from trusted sources only:
 * every file in `./templates` and a render of {@link sampleTemplate} in every template. Never scan rendered user content: Tailwind would turn arbitrary values
 * in user text into CSS, e.g. markup injected through `content-['…']`.
 */
const buildCss = Effect.promise(async () => {
  const templatesDir = new URL("./templates/", import.meta.url);
  const sources = await Promise.all(
    (await readdir(templatesDir)).map(async (file) => ({
      content: await readFile(new URL(file, templatesDir), "utf8"),
      extension: file.split(".").pop() ?? "",
    })),
  );
  const sample = Object.values(resumeTemplates)
    .map((Template) => renderToStaticMarkup(<Template data={sampleTemplate} />))
    .join("")
    .replace(
      /&(amp|lt|gt|quot|#x27|#39);/g,
      (_, entity: string) =>
        ({ amp: "&", lt: "<", gt: ">", quot: '"', "#x27": "'", "#39": "'" })[entity] ?? "",
    );
  const candidates = new Scanner({}).scanFiles([
    ...sources,
    { content: sample, extension: "html" },
  ]);
  const tailwind = await compile(`@import "tailwindcss";`, {
    base: import.meta.dir,
    onDependency() {},
  });
  return tailwind.build(candidates);
});

const escapeHtml = (value: string) =>
  value.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);

const chromeTimeout = "60 seconds";

export const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
    const css = yield* buildCss;
    const fs = yield* FileSystem.FileSystem;
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;

    const html = (data: FilledTemplate, template: ResumeTemplateId) =>
      Effect.sync(() => {
        const Template = resumeTemplates[template];
        return (
          `<!doctype html><html><head><meta charset="utf-8">` +
          `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">` +
          `<title>${escapeHtml(`Resume - ${data.name}`)}</title><style>${css}</style></head>` +
          `<body>${renderToStaticMarkup(<Template data={data} />)}</body></html>`
        );
      });

    // shortcut: one Chrome per request, no concurrency limit; add a semaphore if exports pile up
    const pdf = Effect.fn("pdf")(
      function* (data: FilledTemplate, template: ResumeTemplateId) {
        // The page contains a phone: the directory, Chrome's profile included, is always removed.
        const dir = yield* fs.makeTempDirectoryScoped({ prefix: "resume-export-" });
        const htmlPath = `${dir}/resume.html`;
        const pdfPath = `${dir}/resume.pdf`;
        yield* fs.writeFileString(htmlPath, yield* html(data, template));
        const [exitCode, stderr] = yield* Effect.scoped(
          Effect.gen(function* () {
            const chrome = yield* ChildProcess.make(
              settings.chromePath,
              [
                "--headless",
                `--user-data-dir=${dir}/chrome`,
                `--print-to-pdf=${pdfPath}`,
                "--no-pdf-header-footer",
                `file://${htmlPath}`,
              ],
              { stdin: "ignore", stdout: "ignore", stderr: "pipe", forceKillAfter: "5 seconds" },
            );
            // Drain stderr alongside the exit code so a full pipe cannot block Chrome.
            return yield* Effect.all(
              [chrome.exitCode, Stream.mkString(Stream.decodeText(chrome.stderr))],
              {
                concurrency: 2,
              },
            );
          }),
        ).pipe(Effect.timeout(chromeTimeout));
        if (exitCode !== 0) {
          return yield* Effect.die(new Error(`Chrome exited with ${exitCode}: ${stderr.trim()}`));
        }
        return yield* fs.readFile(pdfPath);
      },
      Effect.scoped,
      Effect.orDie,
      Effect.provideService(ChildProcessSpawner.ChildProcessSpawner, spawner),
    );

    return Service.of({ html, pdf });
  }),
);
