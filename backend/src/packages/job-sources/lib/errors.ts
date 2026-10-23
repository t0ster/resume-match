import { Schema } from "effect";

/** A fetched job page's document did not convert to a job, e.g. a field outside the job vocabulary. */
export class JobConversionFailed extends Schema.TaggedError<JobConversionFailed>()(
  "JobConversionFailed",
  { url: Schema.String, reason: Schema.String },
) {
  override get message() {
    return `Job conversion failed: ${this.reason}: ${this.url}`;
  }
}
