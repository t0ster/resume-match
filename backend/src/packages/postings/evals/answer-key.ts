import type { AssertionValueFunctionContext, GradingResult } from "promptfoo";

import type { SalaryRange } from "#packages/structured-job/schema";

/** An answer-key or extracted range; `consideredMax` is never extracted. */
type Range = Omit<SalaryRange, "consideredMax">;

/** Locations match case-insensitively; every other field exactly. */
const rangeKey = ({ location, min, max, currency, period }: Range) =>
  JSON.stringify([location?.trim().toLowerCase() ?? null, min, max, currency ?? null, period]);

/** Passes when the extracted ranges equal `vars.key` as a set; `null` output equals `[]`. */
export default function answerKey(
  output: string,
  context: AssertionValueFunctionContext,
): GradingResult {
  const actual = ((JSON.parse(output) as Range[] | null) ?? []).map(rangeKey).sort();
  const expected = (JSON.parse(String(context.vars.key)) as Range[]).map(rangeKey).sort();
  const pass = JSON.stringify(actual) === JSON.stringify(expected);
  return {
    pass,
    score: pass ? 1 : 0,
    reason: pass
      ? "Ranges match the key"
      : `Expected ${expected.join(" ")}; got ${actual.join(" ")}`,
  };
}
