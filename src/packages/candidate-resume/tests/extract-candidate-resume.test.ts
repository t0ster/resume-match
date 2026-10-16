import { expect, test } from "bun:test";

import { extractCandidateResume } from "@/packages/candidate-resume";

test("returns the YAML header as metadata for an empty resume body", async () => {
  const result = await extractCandidateResume({
    resume: "---\ncountry: UA\nlanguages:\n  - English\n---\n",
    asOf: "2026-01",
  });

  expect(result).toEqual({
    metadata: { country: "UA", languages: ["English"] },
    lines: [],
    timeline: { roles: [], totalMonths: 0 },
  });
});
