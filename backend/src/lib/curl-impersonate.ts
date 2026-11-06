/**
 * Effect `HttpClient` backed by the curl-impersonate binary (path from `CURL_IMPERSONATE_BIN`), for
 * sites that reject non-browser TLS/HTTP2 fingerprints. Each request runs `curl-impersonate
 * --impersonate <target>` as a subprocess, so curl sends the target browser's fingerprint and
 * headers.
 */
import { Effect, Option, Stream } from "effect";
import { HttpClient, HttpClientError, HttpClientResponse } from "effect/http";
import { ChildProcess, ChildProcessSpawner } from "effect/process";

import { settings } from "./config";

const resultMarker = "\n@@curl-result@@";

/** Headers curl already acted on: `--compressed` decodes the body and changes its length. */
const droppedHeaders = new Set(["content-encoding", "content-length", "transfer-encoding"]);

function collectBytes(stream: Stream.Stream<Uint8Array, unknown>) {
  return Stream.runCollect(stream).pipe(Effect.map((chunks) => Buffer.concat([...chunks])));
}

/**
 * GET-only client impersonating `target`, a curl-impersonate target name such as `"safari270"`.
 * Request headers and bodies are not sent: curl sends the target browser's own headers. Redirects
 * are followed with cookies enabled, like a browser; response bodies are buffered. Other methods
 * and a missing `CURL_IMPERSONATE_BIN` are defects, raised only when a request runs.
 */
export const makeCurlImpersonateHttpClient = Effect.fn("makeCurlImpersonateHttpClient")(function* ({
  target,
}: {
  readonly target: string;
}) {
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  return HttpClient.make((request, url, signal) =>
    Effect.gen(function* () {
      if (request.method !== "GET") {
        return yield* Effect.die(
          new Error(`curl-impersonate client supports GET only, got ${request.method}`),
        );
      }
      const binary = yield* Option.match(settings.curlImpersonateBin, {
        onNone: () => Effect.die(new Error("CURL_IMPERSONATE_BIN is not set")),
        onSome: Effect.succeed,
      });
      const transportError = (description: string, cause?: unknown) =>
        new HttpClientError.HttpClientError({
          reason: new HttpClientError.TransportError({ request, description, cause }),
        });
      const handle = yield* ChildProcess.make(
        binary,
        // `%{stderr}` moves the write-out after curl's own error text, away from the body.
        // `-b ''` enables cookies, so cookie-setting self-redirects end as in a browser, not in a `-L` loop.
        [
          "--impersonate",
          target,
          "--compressed",
          // URLs are sent as given; curl globbing would expand `[1-2]` into several requests.
          "--globoff",
          "-sS",
          "-L",
          "-b",
          "",
          "--max-redirs",
          "5",
          "-w",
          `%{stderr}${resultMarker}%{http_code} %{header_json}`,
          url.href,
        ],
        { stdin: "ignore" },
      ).pipe(Effect.mapError((cause) => transportError("curl failed to start", cause)));
      const [body, stderr, exitCode] = yield* Effect.all(
        [collectBytes(handle.stdout), collectBytes(handle.stderr), handle.exitCode],
        { concurrency: "unbounded" },
      ).pipe(Effect.mapError((cause) => transportError("curl process failed", cause)));
      const [curlErrors = "", result = ""] = stderr.toString("latin1").split(resultMarker);
      const status = Number(result.slice(0, 3));
      if (exitCode !== 0 || !(status >= 100)) {
        return yield* Effect.fail(
          transportError(`curl exited with ${exitCode}: ${curlErrors.trim()}`),
        );
      }
      const headers = new Headers();
      const headerJson = Option.getOrUndefined(Option.liftThrowable(JSON.parse)(result.slice(4)));
      for (const [name, values] of Object.entries((headerJson ?? {}) as Record<string, string[]>)) {
        if (!droppedHeaders.has(name.toLowerCase())) {
          for (const value of values) headers.append(name, value);
        }
      }
      return HttpClientResponse.fromWeb(request, new Response(body, { status, headers }));
    }).pipe(
      // A closed request scope aborts the signal without interrupting this fiber; stop curl then too.
      Effect.raceFirst(
        Effect.callback<never>((resume) => {
          const abort = () => resume(Effect.interrupt);
          if (signal.aborted) abort();
          else signal.addEventListener("abort", abort, { once: true });
          return Effect.sync(() => signal.removeEventListener("abort", abort));
        }),
      ),
      Effect.scoped,
      Effect.provideService(ChildProcessSpawner.ChildProcessSpawner, spawner),
    ),
  );
});
