/**
 * Work history timelines: stated roles resolved as of a month. Pure; computed when needed, never
 * stored.
 * @packageDocumentation
 */
import { Schema } from "effect";

import { yearMonthSchema } from "#lib/dates";

import type { ResumeRole, ResumeTimeline, StatedRole } from "./schema";

/**
 * Resolves stated roles to effective month bounds as of `asOf` ("YYYY-MM", usually the current
 * month): current roles run to `asOf`, later ends are capped at it, and year-only dates span
 * January–December. Months are inclusive; the total counts overlapping roles once.
 * Rejects roles starting after `asOf`.
 */
export function resolveTimeline(roles: readonly StatedRole[], asOf: string): ResumeTimeline {
  const asOfIndex = monthIndex(Schema.decodeUnknownSync(yearMonthSchema)(asOf));
  const ranges: Array<{ start: number; end: number }> = [];
  const resolved: ResumeRole[] = roles.map((role) => {
    const start = monthIndex(role.startDate);
    const statedEnd =
      role.endDate === null
        ? asOfIndex
        : monthIndex(role.endDate) + (role.datePrecision === "year" ? 11 : 0);
    if (start > asOfIndex) throw new Error("Resume role starts after asOf");
    const end = Math.min(statedEnd, asOfIndex);
    ranges.push({ start, end });
    return {
      ...role,
      startDate: formatMonth(start),
      endDate: formatMonth(end),
      months: end - start + 1,
    };
  });
  let totalMonths = 0;
  let coveredEnd = -1;
  for (const { start, end } of ranges.sort((a, b) => a.start - b.start)) {
    totalMonths += Math.max(0, end - Math.max(start, coveredEnd + 1) + 1);
    coveredEnd = Math.max(coveredEnd, end);
  }
  return { roles: resolved, totalMonths };
}

// Year-only dates are approximate calendar-year bounds: January start, December end.
function monthIndex(date: string): number {
  const year = Number(date.slice(0, 4));
  const month = date.length === 4 ? 1 : Number(date.slice(5, 7));
  return year * 12 + month - 1;
}

function formatMonth(index: number): string {
  return `${Math.floor(index / 12)
    .toString()
    .padStart(4, "0")}-${((index % 12) + 1).toString().padStart(2, "0")}`;
}
