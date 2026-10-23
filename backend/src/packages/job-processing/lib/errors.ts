import { Schema } from "effect";

const jobStoreErrorFields = {
  operation: Schema.String,
  /** PostgreSQL SQLSTATE or the connection error code. */
  code: Schema.String,
  cause: Schema.Defect(),
};

/** A temporary database failure; another attempt may recover. */
export class JobStoreUnavailable extends Schema.TaggedError<JobStoreUnavailable>()(
  "JobStoreUnavailable",
  jobStoreErrorFields,
) {
  override get message() {
    return `Job store unavailable during ${this.operation}`;
  }
}

/** A database failure that retrying cannot resolve, such as missing permissions. */
export class JobStoreFailed extends Schema.TaggedError<JobStoreFailed>()(
  "JobStoreFailed",
  jobStoreErrorFields,
) {
  override get message() {
    return `Job store failed during ${this.operation}`;
  }
}

/** Expected database failures, classified at the persistence boundary. */
export type JobStoreError = JobStoreUnavailable | JobStoreFailed;
