import { basename } from "node:path";

import { djinni, jobDescriptionToMarkdown } from "@/packages/crawler";
import { matchCandidateToJob } from "@/packages/matching";
import { candidateFactsSchema, pdfToMarkdown } from "@/packages/pdf-to-markdown";
import { extractCandidateProfile } from "@/packages/structured-candidate";
import { extractJobCriterions } from "@/packages/structured-job";

const usage = `Usage:
  bun src/cli.ts pdf-to-markdown <file.pdf> <candidate-facts-json>
  bun src/cli.ts job-description-to-markdown <url>
  bun src/cli.ts djinni-job-urls <job-list-url>
  bun src/cli.ts structured-job <job.md>
  bun src/cli.ts structured-candidate <resume.md>
  bun src/cli.ts match-raw <candidate.json> <job.json>`;

const [command, path, secondPath] = process.argv.slice(2);
if (!path) {
  console.error(usage);
  process.exit(2);
}

switch (command) {
  case "pdf-to-markdown": {
    if (!secondPath) {
      console.error(usage);
      process.exit(2);
    }
    const candidateFacts = candidateFactsSchema.parse(JSON.parse(secondPath));
    console.log(await pdfToMarkdown(await Bun.file(path).bytes(), candidateFacts));
    break;
  }
  case "job-description-to-markdown": {
    console.log(await jobDescriptionToMarkdown(new URL(path)));
    break;
  }
  case "djinni-job-urls": {
    for (const jobUrl of await djinni.listJobUrls(new URL(path))) console.log(jobUrl.href);
    break;
  }
  case "structured-job": {
    const criterions = await extractJobCriterions(await Bun.file(path).text());
    console.log(JSON.stringify(criterions, null, 2));
    break;
  }
  case "structured-candidate": {
    const profile = await extractCandidateProfile({
      resume: await Bun.file(path).text(),
      documentId: basename(path),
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
  default: {
    console.error(usage);
    process.exit(2);
  }
}
