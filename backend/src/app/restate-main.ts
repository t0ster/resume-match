import { restateServer } from "#packages/endpoints/restate/serve";

import { runBackendServer } from "./lib/server-runtime";

await runBackendServer(restateServer);
