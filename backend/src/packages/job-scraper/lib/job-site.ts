import { Effect } from "effect";

import { UnsupportedJobSite } from "../schema";
import * as djinni from "./djinni";

/** The site module that handles the URL's hostname, and the job source it produces documents of. */
export function jobSite(url: URL) {
  return url.hostname === "djinni.co"
    ? Effect.succeed({ source: "djinni" as const, site: djinni })
    : Effect.fail(new UnsupportedJobSite({ url: url.href }));
}
