import { Schema } from "effect";

/** Calendar month in YYYY-MM form, with a four-digit year and month 01–12. */
export const yearMonthSchema = Schema.String.check(Schema.isPattern(/^\d{4}-(0[1-9]|1[0-2])$/));
