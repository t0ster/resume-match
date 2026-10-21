/**
 * Starts the HTTP API and, with SERVE_RESTATE=true, the Restate endpoint in the same process.
 * Dynamic imports keep server startup behind configuration validation.
 */
import { z } from "zod";

const serveRestate = z
  .enum(["true", "false"])
  .default("false")
  .transform((value) => value === "true")
  .parse(process.env.SERVE_RESTATE);

if (serveRestate) {
  const port = z.coerce.number().int().min(1).max(65535);
  const apiPort = port.default(47382).parse(process.env.API_PORT);
  const restatePort = port.parse(process.env.RESTATE_ENDPOINT_PORT);
  if (apiPort === restatePort) {
    throw new Error("API_PORT and RESTATE_ENDPOINT_PORT must differ when SERVE_RESTATE=true");
  }
  await import("#packages/restate-endpoint/serve");
}

await import("#packages/api/serve");
