import { z } from "zod";

const { RESTATE_ADMIN_URL, RESTATE_ENDPOINT_PORT } = z
  .object({
    RESTATE_ADMIN_URL: z.url(),
    RESTATE_ENDPOINT_PORT: z.coerce.number().int().min(1).max(65535),
  })
  .parse(process.env);

const endpointUrl = `http://127.0.0.1:${RESTATE_ENDPOINT_PORT}`;
const response = await fetch(new URL("/deployments", RESTATE_ADMIN_URL), {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ uri: endpointUrl }),
});
if (!response.ok) {
  throw new Error(`Restate registration failed (${response.status}): ${await response.text()}`);
}
console.log(`Registered Restate endpoint ${endpointUrl}`);
