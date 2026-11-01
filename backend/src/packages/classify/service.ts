/**
 * Jev classifiers: job classifiers read Job Markdown; match classifiers read resume and Job
 * Markdown. Every result has a 0–1 score. Expected model failures are {@link ModelError}s;
 * unexpected failures are defects.
 */
export * as Classify from "./service";

import { Context, type Effect, type Layer } from "effect";

import type { ModelError } from "#lib/llm";

import type * as ClassifySchema from "./schema";

export interface Interface {
  /**
   * Runs the classifier named by `input.classifier`, once; callers own retrying. Invalid input is
   * a defect.
   */
  readonly classify: <K extends ClassifySchema.ClassifierId>(
    input: ClassifySchema.ClassifierInput<K>,
  ) => Effect.Effect<ClassifySchema.ClassifierResult<K>, ModelError>;
}

/** Job and match classifiers. */
export class Service extends Context.Service<Service, Interface>()(
  "resume-match/classify/Classify",
) {}

// TODO(#20): implement.
export declare const layer: Layer.Layer<Service>;
