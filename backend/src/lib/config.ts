/**
 * Backend settings: the only reader of the environment. Every variable is required in every
 * process, except where optional or a default is given; secrets are `Redacted`.
 *
 * Effect code reads {@link appSettings} with `yield*`; other code uses {@link settings}, loaded
 * once at import. Importing this module exits the process when a variable is missing or invalid.
 * Effect reports the first such variable only.
 *
 * Deliberate exception to inert imports, until the backend is a complete Effect program.
 */
import { Config, ConfigProvider, Effect, Exit } from "effect";

/** Description of every backend setting and the environment variable it is read from. */
export const appSettings = Config.all({
  databaseUrl: Config.Redacted("DATABASE_URL"),
  gatewayBaseUrl: Config.URL("GATEWAY_BASE_URL"),
  gatewayApiKey: Config.Redacted("GATEWAY_API_KEY"),
  gatewayModel: Config.NonEmptyString("GATEWAY_MODEL"),
  gatewayServiceTier: Config.option(Config.NonEmptyString("GATEWAY_SERVICE_TIER")),
  judgeModel: Config.NonEmptyString("JUDGE_MODEL"),
  typesafeAiApiKey: Config.Redacted("TYPESAFE_AI_API_KEY"),
  serveRestate: Config.Boolean("SERVE_RESTATE").pipe(Config.withDefault(false)),
  apiPort: Config.Port("API_PORT").pipe(Config.withDefault(47382)),
  restateIngressUrl: Config.URL("RESTATE_INGRESS_URL"),
  restateEndpointPort: Config.Port("RESTATE_ENDPOINT_PORT"),
  /** Path to the `curl-impersonate` binary; checked only when a curl-impersonate request runs. */
  // Not `CURL_IMPERSONATE`: curl-impersonate itself reads that variable as its target name.
  curlImpersonateBin: Config.option(Config.NonEmptyString("CURL_IMPERSONATE_BIN")),
  /** Path to the Chrome binary that prints resume PDFs; checked only when a PDF is printed. */
  chromePath: Config.String("CHROME_PATH").pipe(
    Config.withDefault("/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"),
  ),
});

/** Settings type, as read by {@link appSettings}. */
export type AppSettings = Config.Success<typeof appSettings>;

function loadSettings(): AppSettings {
  const loaded = Effect.runSyncExit(appSettings.parse(ConfigProvider.fromEnv()));
  if (Exit.isSuccess(loaded)) return loaded.value;
  console.error(`Invalid backend settings: ${String(loaded.cause)}`);
  process.exit(1);
}

/** Settings loaded from the environment at import, for code not yet on Effect. */
export const settings: AppSettings = loadSettings();
