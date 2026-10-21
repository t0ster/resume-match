import { z } from "zod";

/** Calendar month in YYYY-MM form, with a four-digit year and month 01–12. */
export const yearMonthSchema = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/);
