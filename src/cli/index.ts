import { parseMarkdownWithMeta, serializeMarkdownWithMeta } from "@/lib/markdown";
import { classify } from "@/packages/classify";
import { djinni, jobDescriptionToMarkdown } from "@/packages/crawler";
import { openFileMatchStore } from "@/packages/match-store/file-store";
import { matchCandidateToJob } from "@/packages/matching-core";
import { pdfCandidateMetadataSchema, pdfToMarkdown } from "@/packages/pdf-to-markdown";
import { candidateMetadataSchema, extractCandidateResume } from "@/packages/structured-candidate";
import { extractCandidateProfile } from "@/packages/structured-candidate-v0";
import { extractJobCriterions, jobMetadataSchema } from "@/packages/structured-job";
import { importToMatchStore, matchJob } from "@/packages/usecase-v0";

const usage = `Usage:
  bun src/cli pdf-to-markdown <file.pdf> <candidate-metadata-json>
  bun src/cli job-description-to-markdown <url>
  bun src/cli djinni-job-urls <job-list-url>
  bun src/cli structured-job <job.md>
  bun src/cli rate-job-professionalism <job.md>
  bun src/cli score-job-professionalism <job.md>
  bun src/cli score-candidate-job-match <resume.md> <job.md>
  bun src/cli structured-candidate <resume.md>
  bun src/cli candidate-resume <resume.md> <as-of-YYYY-MM>
  bun src/cli match-raw <candidate.json> <job.json>
  bun src/cli match <jobs-dir> <resume.md> <store-dir> [--as-of YYYY-MM] [--concurrency N]`;

const [command, path, secondPath, thirdPath] = process.argv.slice(2);

/** Value of a `--name value` option, if given. */
function option(name: string): string | undefined {
  const index = process.argv.indexOf(`--${name}`);
  return index === -1 ? undefined : process.argv[index + 1];
}
if (!path) {
  console.error(usage);
  process.exit(2);
}

switch (command) {
  case "score-candidate-job-match": {
    if (!secondPath) {
      console.error(usage);
      process.exit(2);
    }
    try {
      const { score } = await classify({
        classifier: "cv-relevance",
        resume: parseMarkdownWithMeta(await Bun.file(path).text()),
        jobDescription: parseMarkdownWithMeta(await Bun.file(secondPath).text()),
      });
      console.log(JSON.stringify(score));
    } catch (error) {
      console.error(
        "CV relevance scoring failed:",
        error instanceof Error ? error.message : "Unknown error",
      );
      process.exitCode = 1;
    }
    break;
  }
  case "rate-job-professionalism":
  case "score-job-professionalism": {
    try {
      const description = parseMarkdownWithMeta(await Bun.file(path).text());
      const rating =
        command === "score-job-professionalism"
          ? (await classify({ classifier: "professionalism", jobDescription: description })).score
          : await classify({ classifier: "professionalism-aspects", jobDescription: description });
      console.log(JSON.stringify(rating, null, 2));
    } catch (error) {
      console.error(
        "Job professionalism rating failed:",
        error instanceof Error ? error.message : "Unknown error",
      );
      process.exitCode = 1;
    }
    break;
  }
  case "candidate-resume": {
    if (!secondPath) {
      console.error(usage);
      process.exit(2);
    }
    const document = parseMarkdownWithMeta(await Bun.file(path).text());
    const resume = await extractCandidateResume({
      resume: {
        markdown: document.markdown,
        metadata: candidateMetadataSchema.parse(document.metadata),
      },
      asOf: secondPath,
    });
    console.log(JSON.stringify(resume, null, 2));
    break;
  }
  case "pdf-to-markdown": {
    if (!secondPath) {
      console.error(usage);
      process.exit(2);
    }
    const candidateMetadata = pdfCandidateMetadataSchema.parse(JSON.parse(secondPath));
    console.log(
      serializeMarkdownWithMeta(
        await pdfToMarkdown(await Bun.file(path).bytes(), candidateMetadata),
      ),
    );
    break;
  }
  case "job-description-to-markdown": {
    console.log(serializeMarkdownWithMeta(await jobDescriptionToMarkdown(new URL(path))));
    break;
  }
  case "djinni-job-urls": {
    for (const jobUrl of await djinni.listJobUrls(new URL(path))) console.log(jobUrl.href);
    break;
  }
  case "structured-job": {
    const document = parseMarkdownWithMeta(await Bun.file(path).text());
    const job = await extractJobCriterions({
      markdown: document.markdown,
      metadata: jobMetadataSchema.parse(document.metadata),
    });
    console.log(JSON.stringify(job, null, 2));
    break;
  }
  case "structured-candidate": {
    const profile = await extractCandidateProfile({
      resume: parseMarkdownWithMeta(await Bun.file(path).text()),
    });
    console.log(JSON.stringify(profile, null, 2));
    break;
  }
  case "match-raw": {
    if (!secondPath) {
      console.error(usage);
      process.exit(2);
    }
    const match = await matchCandidateToJob(
      await Bun.file(path).json(),
      await Bun.file(secondPath).json(),
    );
    console.log(JSON.stringify(match, null, 2));
    break;
  }
  case "match": {
    const concurrency = Number(option("concurrency") ?? 4);
    if (!secondPath || !thirdPath || thirdPath.startsWith("--") || !(concurrency >= 1)) {
      console.error(usage);
      process.exit(2);
    }
    const asOf = option("as-of") ?? Temporal.Now.plainDateISO().toPlainYearMonth().toString();
    console.error(`Importing into match store; reference month ${asOf}`);
    const store = openFileMatchStore(thirdPath);
    const { candidateId, jobIds: jobs } = await importToMatchStore({
      jobsDir: path,
      resumePath: secondPath,
      store,
      asOf,
    });
    let failures = 0;
    let next = 0;
    const worker = async () => {
      while (next < jobs.length) {
        const job = jobs[next++]!;
        try {
          await matchJob(store, candidateId, job);
          console.error(`OK ${job}`);
        } catch (error) {
          failures++;
          console.error(`FAIL ${job}: ${error instanceof Error ? error.message : String(error)}`);
        }
      }
    };
    await Promise.all(Array.from({ length: Math.floor(concurrency) }, worker));
    console.error(`Done: ${jobs.length - failures} ok, ${failures} failed`);
    if (failures) process.exitCode = 1;
    break;
  }
  default: {
    console.error(usage);
    process.exit(2);
  }
}
