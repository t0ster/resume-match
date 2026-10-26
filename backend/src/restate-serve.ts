import { restateServer } from "#packages/restate-endpoint/serve";

import { runBackendServer } from "./server-runtime";

await runBackendServer(restateServer);
