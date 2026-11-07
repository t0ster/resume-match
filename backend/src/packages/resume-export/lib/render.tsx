export * as ResumeRenderer from "./render";

import { readFile } from "node:fs/promises";

import { compile } from "@tailwindcss/node";
import { Scanner } from "@tailwindcss/oxide";
import { Context, Effect, FileSystem, Layer, Stream } from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";
import { renderToStaticMarkup } from "react-dom/server";

import { settings } from "#lib/config";

import type { FilledTemplate } from "../schema";
import { ResumeDocument } from "./document";

export interface Interface {
  /** The filled template as one self-contained HTML page: inline CSS, no scripts. */
  readonly html: (template: FilledTemplate) => Effect.Effect<string>;
  /** The filled template printed to an A4 PDF by headless Chrome. */
  readonly pdf: (template: FilledTemplate) => Effect.Effect<Uint8Array>;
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
  skills: [{ category: "Category", skills: "Skills" }],
  employment: [
    { company: "C", title: "T", period: "P", description: ["D"], technologies: ["Tech"] },
  ],
  earlierEmployment: [
    { company: "C", title: "T", period: "P", description: ["D"], technologies: ["Tech"] },
  ],
  education: { degree: "D", institution: "I", period: "P" },
  languages: ["English"],
};

/**
 * The page's CSS, built once from trusted sources only: the template's source and a render of
 * {@link sampleTemplate}. Never scan rendered user content: Tailwind would turn arbitrary values
 * in user text into CSS, e.g. markup injected through `content-['…']`.
 */
const buildCss = Effect.promise(async () => {
  const source = await readFile(new URL("./document.tsx", import.meta.url), "utf8");
  const sample = renderToStaticMarkup(<ResumeDocument data={sampleTemplate} />).replace(
    /&(amp|lt|gt|quot|#x27|#39);/g,
    (_, entity: string) =>
      ({ amp: "&", lt: "<", gt: ">", quot: '"', "#x27": "'", "#39": "'" })[entity] ?? "",
  );
  const candidates = new Scanner({}).scanFiles([
    { content: source, extension: "tsx" },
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

    const html = (template: FilledTemplate) =>
      Effect.sync(
        () =>
          `<!doctype html><html><head><meta charset="utf-8">` +
          `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">` +
          `<title>${escapeHtml(`Resume - ${template.name}`)}</title><style>${css}</style></head>` +
          `<body>${renderToStaticMarkup(<ResumeDocument data={template} />)}</body></html>`,
      );

    // shortcut: one Chrome per request, no concurrency limit; add a semaphore if exports pile up
    const pdf = Effect.fn("pdf")(
      function* (template: FilledTemplate) {
        // The page contains a phone: the directory, Chrome's profile included, is always removed.
        const dir = yield* fs.makeTempDirectoryScoped({ prefix: "resume-export-" });
        const htmlPath = `${dir}/resume.html`;
        const pdfPath = `${dir}/resume.pdf`;
        yield* fs.writeFileString(htmlPath, yield* html(template));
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
