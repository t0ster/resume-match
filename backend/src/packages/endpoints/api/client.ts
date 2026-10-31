/**
 * Typed client of the backend HTTP API, derived from `BackendApi`. Imports only the API contract,
 * so frontend server code can use it without loading backend servers or settings. Calls fail
 * with the endpoint's declared domain errors, plus `HttpClientError` and `SchemaError` for
 * transport and decoding failures; a 500 is an undeclared failure.
 *
 * @packageDocumentation
 */
export * as BackendApiClient from "./client";

import { Context, Layer } from "effect";
import { FetchHttpClient } from "effect/http";
import { HttpApiClient } from "effect/http-api";

import { BackendApi } from "./api";

export type Interface = HttpApiClient.ForApi<typeof BackendApi>;

export class Service extends Context.Service<Service, Interface>()(
  "resume-match/endpoints/api/BackendApiClient",
) {}

export const layer = (options: { readonly baseUrl: string | URL }) =>
  Layer.effect(Service, HttpApiClient.make(BackendApi, { baseUrl: options.baseUrl })).pipe(
    Layer.provide(FetchHttpClient.layer),
  );
