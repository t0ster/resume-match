import { basename } from "node:path";
import { extractCandidateProfile } from "./packages/candidate-profile";

const resumePath = process.argv[2];
if (!resumePath) {
  console.error("Usage: bun src/cli.ts <resume.md>");
  process.exit(2);
}

const profile = await extractCandidateProfile({
  resume: await Bun.file(resumePath).text(),
  documentId: basename(resumePath),
});
console.log(JSON.stringify(profile, null, 2));
