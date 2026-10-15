import { basename } from "node:path";
import { extractCandidateProfile } from "@/packages/candidate-profile";
import { jobDescriptionToMarkdown } from "@/packages/job-description-to-markdown";
import { pdfToMarkdown } from "@/packages/pdf-to-markdown";

const usage = `Usage:
  bun src/cli.ts pdf-to-markdown <file.pdf>
  bun src/cli.ts job-description-to-markdown <url>
  bun src/cli.ts candidate-profile <resume.md>`;

const [command, path] = process.argv.slice(2);
if (!path) {
  console.error(usage);
  process.exit(2);
}

switch (command) {
  case "pdf-to-markdown": {
    console.log(await pdfToMarkdown(await Bun.file(path).bytes()));
    break;
  }
  case "job-description-to-markdown": {
    console.log(await jobDescriptionToMarkdown(new URL(path)));
    break;
  }
  case "candidate-profile": {
    const profile = await extractCandidateProfile({
      resume: await Bun.file(path).text(),
      documentId: basename(path),
    });
    console.log(JSON.stringify(profile, null, 2));
    break;
  }
  default: {
    console.error(usage);
    process.exit(2);
  }
}
