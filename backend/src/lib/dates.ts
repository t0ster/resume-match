import { DateTime, Option, Schema } from "effect";

/** Calendar month in YYYY-MM form, with a four-digit year and month 01–12. */
export const yearMonthSchema = Schema.String.check(Schema.isPattern(/^\d{4}-(0[1-9]|1[0-2])$/));

/** Calendar day in YYYY-MM-DD form that names a real day, e.g. "2026-11-29"; no time or zone. */
export const plainDateSchema = Schema.String.check(
  Schema.makeFilter((text) => Option.isSome(parsePlainDate(text)), {
    expected: "a YYYY-MM-DD calendar date",
  }),
);

/**
 * ISO 8601 extended format: a calendar date, then optionally a time (seconds and a 1–9 digit
 * fraction optional) and an offset ("Z", "±HH", "±HHMM" or "±HH:MM").
 */
const isoDateTime =
  /^(\d{4})-(\d{2})-(\d{2})(?:[Tt ](\d{2}):(\d{2})(?::(\d{2})(?:[.,](\d{1,9}))?)?)?(?:([Zz])|([+-])(\d{2})(?::?(\d{2}))?)?$/;

/** The text's wall-clock parts, whether it has a time, and its offset in ms; undefined unless a real date and time. */
function parseIso(text: string) {
  const match = isoDateTime.exec(text);
  if (!match) return undefined;
  const [
    ,
    year,
    month,
    day,
    hour,
    minute,
    second,
    fraction,
    zulu,
    sign,
    offsetHours,
    offsetMinutes,
  ] = match;
  const parts = {
    year: Number(year),
    month: Number(month),
    day: Number(day),
    hour: Number(hour ?? 0),
    minute: Number(minute ?? 0),
    second: Number(second ?? 0),
    millisecond: Number((fraction ?? "").padEnd(3, "0").slice(0, 3)),
  };
  // Out-of-range parts roll over (Feb 30 → Mar 2, 24:00 → next day): round-trip to reject them.
  const wallClock = DateTime.toPartsUtc(DateTime.makeUnsafe(parts));
  if (Object.entries(parts).some(([key, value]) => wallClock[key as keyof typeof parts] !== value))
    return undefined;
  if (Number(offsetHours ?? 0) > 23 || Number(offsetMinutes ?? 0) > 59) return undefined;
  const offsetMillis = zulu
    ? 0
    : sign
      ? (sign === "-" ? -1 : 1) * (Number(offsetHours) * 60 + Number(offsetMinutes ?? 0)) * 60_000
      : undefined;
  return { parts, hasTime: hour !== undefined, offsetMillis };
}

/** A date-only `YYYY-MM-DD` that names a real calendar day, as midnight UTC. */
export function parsePlainDate(text: string): Option.Option<DateTime.Utc> {
  const parsed = /^\d{4}-\d{2}-\d{2}$/.test(text) ? parseIso(text) : undefined;
  return parsed ? Option.some(DateTime.makeUnsafe(parsed.parts)) : Option.none();
}

/** An ISO 8601 date-time with an offset, e.g. "2026-12-04T11:41:39+00", as the instant it names. */
export function parseOffsetDateTime(text: string): Option.Option<DateTime.Utc> {
  const parsed = parseIso(text);
  return parsed?.hasTime && parsed.offsetMillis !== undefined
    ? Option.some(
        DateTime.makeUnsafe(
          DateTime.makeUnsafe(parsed.parts).epochMilliseconds - parsed.offsetMillis,
        ),
      )
    : Option.none();
}

/**
 * An ISO 8601 date-time without an offset, read as wall-clock time in the IANA time zone;
 * DST gaps and repeats resolve "compatible" (repeated: earlier; skipped: later).
 */
export function parseLocalDateTime(text: string, timeZone: string): Option.Option<DateTime.Utc> {
  const parsed = parseIso(text);
  return parsed?.hasTime && parsed.offsetMillis === undefined
    ? DateTime.makeZoned(parsed.parts, { timeZone, adjustForTimeZone: true }).pipe(
        Option.map(DateTime.toUtc),
      )
    : Option.none();
}
