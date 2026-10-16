import { expect, test } from "bun:test";

import { extractCandidateResume } from "@/packages/candidate-resume";

test("preserves metadata for an empty resume body", async () => {
  const result = await extractCandidateResume({
    resume: { markdown: "", metadata: { country: "UA", languages: ["English"] } },
    asOf: "2026-01",
  });

  expect(result).toEqual({
    metadata: { country: "UA", languages: ["English"] },
    lines: [],
    timeline: { roles: [], totalMonths: 0 },
  });
});
